import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config, ITEM_STATUS, OPEN_MATCHABLE_STATUSES } from '../../server/config.js';

/**
 * Generates a short collision-resistant unique identifier with a prefix.
 * @param {string} prefix
 * @returns {string}
 */
export function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Creates an in-memory storage adapter with local disk image saving.
 * Implements the full async repository interface shared with FirestoreStorage.
 * @param {{ uploadsDir?: string, seedPath?: string }} [options]
 */
export function createMemoryStorage(options = {}) {
  const uploadsDir = options.uploadsDir || config.uploadsDir;
  const seedPath = options.seedPath || path.join(config.dataDir, 'seed.json');

  const db = {
    users: new Map(),
    items: new Map(),
    matches: new Map(),
    claims: new Map(),
    notifications: new Map(),
    agentLogs: new Map(),
    recoveries: new Map(),
    deliveryLogs: [],
    auditLogs: [],
    messages: new Map(),
  };

  /**
   * Marks open items older than 30 days as EXPIRED.
   */
  function sweepExpiredItems() {
    const cutoff = Date.now() - config.itemExpiryDays * 24 * 60 * 60 * 1000;
    for (const item of db.items.values()) {
      if (OPEN_MATCHABLE_STATUSES.has(item.status)) {
        const createdMs = Date.parse(item.createdAt || item.dateTime);
        if (!Number.isNaN(createdMs) && createdMs < cutoff) {
          item.status = ITEM_STATUS.EXPIRED;
        }
      }
    }
  }

  return {
    backend: 'memory',

    async init({ seed = true } = {}) {
      try {
        await fs.mkdir(uploadsDir, { recursive: true });
      } catch {
        // Serverless filesystems (e.g. Vercel /var/task) are read-only; saveImage falls back to data URI
      }
      if (seed && db.items.size === 0) {
        await this.seedFromFile(seedPath);
      }
      sweepExpiredItems();
    },

    async seedFromFile(filePath = seedPath) {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw);

      for (const user of parsed.users || []) {
        db.users.set(user.id, { ...user });
      }
      for (const item of parsed.items || []) {
        db.items.set(item.id, { ...item });
      }
      for (const match of parsed.matches || []) {
        db.matches.set(match.id, { ...match });
      }
      for (const claim of parsed.claims || []) {
        db.claims.set(claim.id, { ...claim });
      }
      for (const notification of parsed.notifications || []) {
        db.notifications.set(notification.id, { ...notification });
      }
      for (const log of parsed.agentLogs || []) {
        db.agentLogs.set(log.id, { ...log });
      }
      for (const rec of parsed.recoveries || []) {
        db.recoveries.set(rec.matchId, { ...rec });
      }
    },

    async reset() {
      db.users.clear();
      db.items.clear();
      db.matches.clear();
      db.claims.clear();
      db.notifications.clear();
      db.agentLogs.clear();
      db.recoveries.clear();
      db.deliveryLogs.length = 0;
      db.auditLogs.length = 0;
      db.messages.clear();
    },

    // --- Users ---
    async createUser(data) {
      const user = {
        id: data.id || generateId('usr'),
        name: data.name,
        email: data.email.toLowerCase(),
        role: data.role,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.users.set(user.id, user);
      return { ...user };
    },

    async getUserById(id) {
      const user = db.users.get(id);
      return user ? { ...user } : null;
    },

    async getUserByEmail(email) {
      const normalized = email.toLowerCase();
      for (const user of db.users.values()) {
        if (user.email === normalized) return { ...user };
      }
      return null;
    },

    async listUsers(filter = {}) {
      let list = Array.from(db.users.values());
      if (filter.role) list = list.filter((u) => u.role === filter.role);
      return list.map((u) => ({ ...u }));
    },

    // --- Items ---
    async createItem(data) {
      const item = {
        id: data.id || generateId('itm'),
        type: data.type,
        title: data.title,
        description: data.description,
        category: data.category,
        location: data.location,
        dateTime: data.dateTime || new Date().toISOString(),
        imageUrl: data.imageUrl || null,
        imageAlt: data.imageAlt || data.title,
        fingerprint: data.fingerprint || {},
        hiddenDetails: data.hiddenDetails || '',
        status: data.status || ITEM_STATUS.REPORTED,
        reporterId: data.reporterId,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.items.set(item.id, item);
      return { ...item };
    },

    async getItemById(id) {
      sweepExpiredItems();
      const item = db.items.get(id);
      return item ? { ...item } : null;
    },

    async listItems(filters = {}) {
      sweepExpiredItems();
      let list = Array.from(db.items.values());

      if (filters.type) {
        list = list.filter((i) => i.type === filters.type.toUpperCase());
      }
      if (filters.category) {
        list = list.filter((i) => i.category === filters.category.toLowerCase());
      }
      if (filters.location) {
        const loc = filters.location.toLowerCase();
        list = list.filter((i) => i.location.toLowerCase().includes(loc));
      }
      if (filters.status) {
        list = list.filter((i) => i.status === filters.status.toUpperCase());
      }
      if (filters.q) {
        const q = filters.q.toLowerCase();
        list = list.filter(
          (i) =>
            i.title.toLowerCase().includes(q) ||
            i.description.toLowerCase().includes(q) ||
            i.category.toLowerCase().includes(q) ||
            i.location.toLowerCase().includes(q) ||
            (i.fingerprint?.keywords || []).some((k) => k.toLowerCase().includes(q))
        );
      }

      list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return list.map((i) => ({ ...i }));
    },

    async updateItem(id, patch) {
      const existing = db.items.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, id };
      db.items.set(id, updated);
      return { ...updated };
    },

    // --- Matches ---
    async createMatch(data) {
      const match = {
        id: data.id || generateId('mtc'),
        lostItemId: data.lostItemId,
        foundItemId: data.foundItemId,
        score: data.score,
        tier: data.tier,
        breakdown: data.breakdown,
        reasoning: data.reasoning,
        status: data.status || 'POTENTIAL_MATCH',
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.matches.set(match.id, match);
      return { ...match };
    },

    async getMatchById(id) {
      const m = db.matches.get(id);
      return m ? { ...m } : null;
    },

    async findMatchByPair(lostItemId, foundItemId) {
      for (const m of db.matches.values()) {
        if (m.lostItemId === lostItemId && m.foundItemId === foundItemId) {
          return { ...m };
        }
      }
      return null;
    },

    async listMatches() {
      return Array.from(db.matches.values())
        .sort((a, b) => b.score - a.score)
        .map((m) => ({ ...m }));
    },

    async listMatchesForItem(itemId) {
      return Array.from(db.matches.values())
        .filter((m) => m.lostItemId === itemId || m.foundItemId === itemId)
        .sort((a, b) => b.score - a.score)
        .map((m) => ({ ...m }));
    },

    async updateMatch(id, patch) {
      const existing = db.matches.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, id };
      db.matches.set(id, updated);
      return { ...updated };
    },

    // --- Claims ---
    async createClaim(data) {
      const claim = {
        id: data.id || generateId('clm'),
        matchId: data.matchId,
        claimantId: data.claimantId,
        questions: data.questions || [],
        hiddenAnswers: data.hiddenAnswers || [],
        answers: data.answers || [],
        verdict: data.verdict || 'PENDING',
        score: data.score ?? null,
        attempts: data.attempts || 0,
        reasoning: data.reasoning || '',
        flagged: Boolean(data.flagged),
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.claims.set(claim.id, claim);
      return { ...claim };
    },

    async getClaimById(id) {
      const c = db.claims.get(id);
      return c ? { ...c } : null;
    },

    async getClaimByMatchId(matchId) {
      for (const c of db.claims.values()) {
        if (c.matchId === matchId) return { ...c };
      }
      return null;
    },

    async listClaims(filters = {}) {
      let list = Array.from(db.claims.values());
      if (filters.flagged !== undefined) {
        list = list.filter((c) => Boolean(c.flagged) === Boolean(filters.flagged));
      }
      if (filters.verdict) {
        list = list.filter((c) => c.verdict === filters.verdict);
      }
      list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return list.map((c) => ({ ...c }));
    },

    async updateClaim(id, patch) {
      const existing = db.claims.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, id };
      db.claims.set(id, updated);
      return { ...updated };
    },

    // --- Notifications ---
    async createNotification(data) {
      const notif = {
        id: data.id || generateId('ntf'),
        userId: data.userId,
        type: data.type,
        message: data.message,
        link: data.link || '/',
        read: Boolean(data.read),
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.notifications.set(notif.id, notif);
      return { ...notif };
    },

    async listNotifications(userId) {
      let list = Array.from(db.notifications.values());
      if (userId) {
        list = list.filter((n) => n.userId === userId || n.userId === 'ALL');
      }
      list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return list.map((n) => ({ ...n }));
    },

    async markNotificationRead(id) {
      const existing = db.notifications.get(id);
      if (!existing) return null;
      existing.read = true;
      return { ...existing };
    },

    // --- Agent Logs ---
    async createAgentLog(data) {
      const log = {
        id: data.id || generateId('log'),
        itemId: data.itemId,
        agent: data.agent,
        icon: data.icon || '🤖',
        status: data.status,
        summary: data.summary,
        details: data.details || null,
        durationMs: data.durationMs || 0,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.agentLogs.set(log.id, log);
      return { ...log };
    },

    async listAgentLogs(itemId) {
      let list = Array.from(db.agentLogs.values());
      if (itemId) list = list.filter((l) => l.itemId === itemId);
      list.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      return list.map((l) => ({ ...l }));
    },

    // --- Recovery ---
    async saveRecovery(data) {
      const rec = {
        matchId: data.matchId,
        location: data.location,
        proposedSlots: data.proposedSlots || [],
        selectedSlot: data.selectedSlot || null,
        pickupCode: data.pickupCode,
        qrDataUrl: data.qrDataUrl || null,
        instructions: data.instructions || '',
        status: data.status || 'PROPOSED',
        codeAttempts: data.codeAttempts || 0,
        confirmedAt: data.confirmedAt || null,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      db.recoveries.set(rec.matchId, rec);
      return { ...rec };
    },

    async getRecoveryByMatchId(matchId) {
      const rec = db.recoveries.get(matchId);
      return rec ? { ...rec } : null;
    },

    // --- Simulated Email/SMS Delivery Log ---
    async addDeliveryLog(entry) {
      const record = {
        id: generateId('dlv'),
        ...entry,
        createdAt: new Date().toISOString(),
      };
      db.deliveryLogs.push(record);
      return record;
    },

    async listDeliveryLogs() {
      return [...db.deliveryLogs];
    },

    // --- Admin Audit Log ---
    async addAuditLog(entry) {
      const record = {
        id: generateId('aud'),
        ...entry,
        createdAt: new Date().toISOString(),
      };
      db.auditLogs.push(record);
      return { ...record };
    },

    async listAuditLogs() {
      return db.auditLogs.slice().reverse().map((a) => ({ ...a }));
    },

    // --- Masked Match Messages ---
    async createMessage(data) {
      const msg = {
        id: generateId('msg'),
        matchId: data.matchId,
        senderId: data.senderId,
        senderRole: data.senderRole,
        senderAlias: data.senderAlias,
        body: data.body,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      if (!db.messages.has(msg.matchId)) {
        db.messages.set(msg.matchId, []);
      }
      db.messages.get(msg.matchId).push(msg);
      return { ...msg };
    },

    async listMessagesForMatch(matchId) {
      const list = db.messages.get(matchId) || [];
      return list.map((m) => ({ ...m }));
    },

    // --- Local Image Storage (with serverless data-URI fallback) ---
    async saveImage(buffer, extension = 'jpg') {
      try {
        await fs.mkdir(uploadsDir, { recursive: true });
        const filename = `${generateId('img')}.${extension}`;
        const dest = path.join(uploadsDir, filename);
        await fs.writeFile(dest, buffer);
        return `/uploads/${filename}`;
      } catch {
        const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
        const mime = mimeMap[String(extension).toLowerCase()] || 'image/jpeg';
        return `data:${mime};base64,${buffer.toString('base64')}`;
      }
    },
  };
}
