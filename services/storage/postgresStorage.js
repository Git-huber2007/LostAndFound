import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { config } from '../../server/config.js';

const { Pool } = pg;

function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

/**
 * Neon / PostgreSQL storage adapter implementing the FindIt Detective storage interface.
 * Uses parameterized JSONB document storage with automatic schema creation and seeding.
 *
 * @param {string} [connectionString]
 * @param {any} [customPool] - optional pg.Pool-compatible instance for unit tests
 */
export function createPostgresStorage(connectionString = config.databaseUrl, customPool = null) {
  const needsSsl =
    /sslmode=require|neon\.tech/i.test(connectionString) || config.nodeEnv === 'production';

  const pool =
    customPool ||
    new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 10000,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });

  const seedPath = path.join(config.dataDir, 'seed.json');

  async function upsert(collection, id, record) {
    const createdAt = record.createdAt || new Date().toISOString();
    const payload = { ...record, createdAt };
    await pool.query(
      `INSERT INTO findit_records (collection, id, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4::timestamptz)
       ON CONFLICT (collection, id)
       DO UPDATE SET data = EXCLUDED.data`,
      [collection, id, JSON.stringify(payload), createdAt]
    );
    return payload;
  }

  async function getById(collection, id) {
    const { rows } = await pool.query(
      `SELECT data FROM findit_records WHERE collection = $1 AND id = $2 LIMIT 1`,
      [collection, id]
    );
    return rows[0]?.data || null;
  }

  async function listCollection(collection, order = 'DESC') {
    const dir = order === 'ASC' ? 'ASC' : 'DESC';
    const { rows } = await pool.query(
      `SELECT data FROM findit_records WHERE collection = $1 ORDER BY created_at ${dir}`,
      [collection]
    );
    return rows.map((r) => r.data);
  }

  return {
    backend: 'neon-postgres',

    async init({ seed = true } = {}) {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS findit_records (
          collection TEXT NOT NULL,
          id TEXT NOT NULL,
          data JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (collection, id)
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_findit_records_col_created
        ON findit_records (collection, created_at DESC);
      `);

      if (seed) {
        const existing = await pool.query(
          `SELECT 1 FROM findit_records WHERE collection = 'items' LIMIT 1`
        );
        if (existing.rowCount === 0) {
          await this.seedFromFile(seedPath);
        }
      }
    },

    async seedFromFile(filePath = seedPath) {
      const raw = await fs.readFile(filePath, 'utf-8');
      const data = JSON.parse(raw);
      for (const u of data.users || []) await upsert('users', u.id, u);
      for (const i of data.items || []) await upsert('items', i.id, i);
      for (const m of data.matches || []) await upsert('matches', m.id, m);
      for (const c of data.claims || []) await upsert('claims', c.id, c);
      for (const r of data.recoveries || []) await upsert('recoveries', r.matchId, r);
      for (const n of data.notifications || []) await upsert('notifications', n.id, n);
      for (const l of data.agentLogs || []) await upsert('agentLogs', l.id, l);
      for (const d of data.deliveryLogs || []) await upsert('deliveryLogs', d.id, d);
    },

    async reset() {
      await pool.query(`DELETE FROM findit_records`);
    },

    async close() {
      await pool.end();
    },

    // --- Users ---
    async createUser(data) {
      const id = data.id || generateId('usr');
      return upsert('users', id, {
        id,
        name: data.name,
        email: String(data.email || '').toLowerCase(),
        role: data.role || 'owner',
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async getUserById(id) {
      return getById('users', id);
    },

    async getUserByEmail(email) {
      const lower = String(email || '').toLowerCase();
      const { rows } = await pool.query(
        `SELECT data FROM findit_records WHERE collection = 'users' AND LOWER(data->>'email') = $1 LIMIT 1`,
        [lower]
      );
      return rows[0]?.data || null;
    },

    async listUsers(filter = {}) {
      const users = await listCollection('users', 'DESC');
      return filter.role ? users.filter((u) => u.role === filter.role) : users;
    },

    // --- Items ---
    async createItem(data) {
      const id = data.id || generateId('itm');
      return upsert('items', id, {
        id,
        type: data.type,
        title: data.title,
        description: data.description,
        category: data.category,
        location: data.location,
        dateTime: data.dateTime,
        imageUrl: data.imageUrl || null,
        imageAlt: data.imageAlt || data.title,
        fingerprint: data.fingerprint || {},
        hiddenDetails: data.hiddenDetails || '',
        status: data.status || 'REPORTED',
        reporterId: data.reporterId,
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async getItemById(id) {
      return getById('items', id);
    },

    async listItems(filters = {}) {
      let list = await listCollection('items', 'DESC');
      if (filters.type) list = list.filter((i) => i.type === filters.type);
      if (filters.category) list = list.filter((i) => i.category === filters.category);
      if (filters.location) {
        const loc = filters.location.toLowerCase();
        list = list.filter((i) => (i.location || '').toLowerCase().includes(loc));
      }
      if (filters.status) list = list.filter((i) => i.status === filters.status);
      if (filters.reporterId) list = list.filter((i) => i.reporterId === filters.reporterId);
      if (filters.q) {
        const q = filters.q.toLowerCase();
        list = list.filter((i) => {
          const hay = [
            i.title,
            i.description,
            i.category,
            i.location,
            i.fingerprint?.brand,
            i.fingerprint?.primaryColor,
            ...(i.fingerprint?.keywords || []),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        });
      }
      return list;
    },

    async updateItem(id, patch) {
      const existing = await getById('items', id);
      if (!existing) return null;
      return upsert('items', id, { ...existing, ...patch, id });
    },

    // --- Matches ---
    async createMatch(data) {
      const id = data.id || generateId('mtc');
      return upsert('matches', id, {
        id,
        lostItemId: data.lostItemId,
        foundItemId: data.foundItemId,
        score: data.score,
        tier: data.tier,
        breakdown: data.breakdown,
        reasoning: data.reasoning,
        status: data.status || 'POTENTIAL_MATCH',
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async getMatchById(id) {
      return getById('matches', id);
    },

    async findMatchByPair(lostItemId, foundItemId) {
      const matches = await listCollection('matches', 'DESC');
      return matches.find((m) => m.lostItemId === lostItemId && m.foundItemId === foundItemId) || null;
    },

    async listMatches() {
      const matches = await listCollection('matches', 'DESC');
      return matches.sort((a, b) => (b.score || 0) - (a.score || 0));
    },

    async listMatchesForItem(itemId) {
      const matches = await this.listMatches();
      return matches.filter((m) => m.lostItemId === itemId || m.foundItemId === itemId);
    },

    async updateMatch(id, patch) {
      const existing = await getById('matches', id);
      if (!existing) return null;
      return upsert('matches', id, { ...existing, ...patch, id });
    },

    // --- Claims ---
    async createClaim(data) {
      const id = data.id || generateId('clm');
      return upsert('claims', id, {
        id,
        matchId: data.matchId,
        claimantId: data.claimantId,
        locale: data.locale || 'en',
        questions: data.questions || [],
        hiddenAnswers: data.hiddenAnswers || [],
        answers: data.answers || [],
        verdict: data.verdict || 'PENDING',
        score: data.score ?? null,
        attempts: data.attempts || 0,
        reasoning: data.reasoning || '',
        flagged: Boolean(data.flagged),
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async getClaimById(id) {
      return getById('claims', id);
    },

    async getClaimByMatchId(matchId) {
      const claims = await listCollection('claims', 'DESC');
      return claims.find((c) => c.matchId === matchId) || null;
    },

    async listClaims(filters = {}) {
      let claims = await listCollection('claims', 'DESC');
      if (filters.flagged !== undefined) {
        claims = claims.filter((c) => Boolean(c.flagged) === Boolean(filters.flagged));
      }
      if (filters.claimantId) {
        claims = claims.filter((c) => c.claimantId === filters.claimantId);
      }
      return claims;
    },

    async updateClaim(id, patch) {
      const existing = await getById('claims', id);
      if (!existing) return null;
      return upsert('claims', id, { ...existing, ...patch, id });
    },

    // --- Notifications ---
    async createNotification(data) {
      const id = data.id || generateId('ntf');
      return upsert('notifications', id, {
        id,
        userId: data.userId,
        type: data.type,
        message: data.message,
        link: data.link || '/',
        read: Boolean(data.read),
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async listNotifications(userId) {
      const all = await listCollection('notifications', 'DESC');
      return userId ? all.filter((n) => n.userId === userId || n.userId === 'ALL') : all;
    },

    async markNotificationRead(id) {
      const existing = await getById('notifications', id);
      if (!existing) return null;
      return upsert('notifications', id, { ...existing, read: true });
    },

    // --- Agent Logs ---
    async createAgentLog(data) {
      const id = data.id || generateId('log');
      return upsert('agentLogs', id, {
        id,
        itemId: data.itemId,
        agent: data.agent,
        icon: data.icon || '🤖',
        status: data.status,
        summary: data.summary,
        details: data.details || null,
        durationMs: data.durationMs || 0,
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async listAgentLogs(itemId) {
      const logs = await listCollection('agentLogs', 'ASC');
      return itemId ? logs.filter((l) => l.itemId === itemId) : logs;
    },

    // --- Recoveries ---
    async saveRecovery(data) {
      return upsert('recoveries', data.matchId, {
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
      });
    },

    async getRecoveryByMatchId(matchId) {
      return getById('recoveries', matchId);
    },

    // --- Delivery Logs ---
    async addDeliveryLog(entry) {
      const id = generateId('dlv');
      return upsert('deliveryLogs', id, {
        id,
        ...entry,
        createdAt: new Date().toISOString(),
      });
    },

    async listDeliveryLogs() {
      return listCollection('deliveryLogs', 'DESC');
    },

    // --- Admin Audit Logs ---
    async addAuditLog(entry) {
      const id = generateId('aud');
      return upsert('auditLogs', id, {
        id,
        ...entry,
        createdAt: new Date().toISOString(),
      });
    },

    async listAuditLogs() {
      return listCollection('auditLogs', 'DESC');
    },

    // --- Masked Match Messages ---
    async createMessage(data) {
      const id = data.id || generateId('msg');
      return upsert('messages', id, {
        id,
        matchId: data.matchId,
        senderId: data.senderId,
        senderRole: data.senderRole,
        senderAlias: data.senderAlias,
        body: data.body,
        createdAt: data.createdAt || new Date().toISOString(),
      });
    },

    async listMessagesForMatch(matchId) {
      const all = await listCollection('messages', 'ASC');
      return all.filter((m) => m.matchId === matchId);
    },

    // --- Image Upload (Serverless-safe inline data URL for Vercel + Neon) ---
    async saveImage(buffer, extension = 'jpg') {
      const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
      const mime = mimeMap[String(extension).toLowerCase()] || 'image/jpeg';
      return `data:${mime};base64,${buffer.toString('base64')}`;
    },
  };
}
