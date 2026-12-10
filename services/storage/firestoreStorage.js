import { config } from '../../server/config.js';
import { generateId } from './memoryStorage.js';

/**
 * Creates a Firebase Firestore + Firebase Storage adapter.
 * Lazy-loads firebase-admin only when Firebase credentials are configured.
 */
export async function createFirestoreStorage() {
  const { initializeApp, cert, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getStorage } = await import('firebase-admin/storage');

  if (getApps().length === 0) {
    initializeApp({
      credential: cert({
        projectId: config.firebase.projectId,
        clientEmail: config.firebase.clientEmail,
        privateKey: config.firebase.privateKey,
      }),
      storageBucket: config.firebase.storageBucket || undefined,
    });
  }

  const firestore = getFirestore();
  const bucket = config.firebase.storageBucket ? getStorage().bucket() : null;

  return {
    backend: 'firestore',

    async init() {
      // Firestore collections are created on demand.
    },

    async createUser(data) {
      const id = data.id || generateId('usr');
      const user = {
        id,
        name: data.name,
        email: data.email.toLowerCase(),
        role: data.role,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('users').doc(id).set(user);
      return user;
    },

    async getUserById(id) {
      const doc = await firestore.collection('users').doc(id).get();
      return doc.exists ? doc.data() : null;
    },

    async getUserByEmail(email) {
      const snap = await firestore
        .collection('users')
        .where('email', '==', email.toLowerCase())
        .limit(1)
        .get();
      return snap.empty ? null : snap.docs[0].data();
    },

    async listUsers(filter = {}) {
      /** @type {any} */
      let ref = firestore.collection('users');
      if (filter.role) ref = ref.where('role', '==', filter.role);
      const snap = await ref.get();
      return snap.docs.map((d) => d.data());
    },

    async createItem(data) {
      const id = data.id || generateId('itm');
      const item = {
        id,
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
        status: data.status || 'REPORTED',
        reporterId: data.reporterId,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('items').doc(id).set(item);
      return item;
    },

    async getItemById(id) {
      const doc = await firestore.collection('items').doc(id).get();
      return doc.exists ? doc.data() : null;
    },

    async listItems(filters = {}) {
      const snap = await firestore.collection('items').get();
      let list = snap.docs.map((d) => d.data());
      if (filters.type) list = list.filter((i) => i.type === filters.type.toUpperCase());
      if (filters.category) list = list.filter((i) => i.category === filters.category.toLowerCase());
      if (filters.location) {
        const loc = filters.location.toLowerCase();
        list = list.filter((i) => i.location.toLowerCase().includes(loc));
      }
      if (filters.status) list = list.filter((i) => i.status === filters.status.toUpperCase());
      if (filters.q) {
        const q = filters.q.toLowerCase();
        list = list.filter(
          (i) =>
            i.title.toLowerCase().includes(q) ||
            i.description.toLowerCase().includes(q) ||
            i.location.toLowerCase().includes(q)
        );
      }
      return list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    },

    async updateItem(id, patch) {
      await firestore.collection('items').doc(id).set(patch, { merge: true });
      return this.getItemById(id);
    },

    async createMatch(data) {
      const id = data.id || generateId('mtc');
      const match = {
        id,
        ...data,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('matches').doc(id).set(match);
      return match;
    },

    async getMatchById(id) {
      const doc = await firestore.collection('matches').doc(id).get();
      return doc.exists ? doc.data() : null;
    },

    async findMatchByPair(lostItemId, foundItemId) {
      const snap = await firestore
        .collection('matches')
        .where('lostItemId', '==', lostItemId)
        .where('foundItemId', '==', foundItemId)
        .limit(1)
        .get();
      return snap.empty ? null : snap.docs[0].data();
    },

    async listMatches() {
      const snap = await firestore.collection('matches').get();
      return snap.docs.map((d) => d.data()).sort((a, b) => b.score - a.score);
    },

    async listMatchesForItem(itemId) {
      const all = await this.listMatches();
      return all.filter((m) => m.lostItemId === itemId || m.foundItemId === itemId);
    },

    async updateMatch(id, patch) {
      await firestore.collection('matches').doc(id).set(patch, { merge: true });
      return this.getMatchById(id);
    },

    async createClaim(data) {
      const id = data.id || generateId('clm');
      const claim = {
        id,
        ...data,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('claims').doc(id).set(claim);
      return claim;
    },

    async getClaimById(id) {
      const doc = await firestore.collection('claims').doc(id).get();
      return doc.exists ? doc.data() : null;
    },

    async getClaimByMatchId(matchId) {
      const snap = await firestore
        .collection('claims')
        .where('matchId', '==', matchId)
        .limit(1)
        .get();
      return snap.empty ? null : snap.docs[0].data();
    },

    async listClaims(filters = {}) {
      const snap = await firestore.collection('claims').get();
      let list = snap.docs.map((d) => d.data());
      if (filters.flagged !== undefined) {
        list = list.filter((c) => Boolean(c.flagged) === Boolean(filters.flagged));
      }
      return list;
    },

    async updateClaim(id, patch) {
      await firestore.collection('claims').doc(id).set(patch, { merge: true });
      return this.getClaimById(id);
    },

    async createNotification(data) {
      const id = data.id || generateId('ntf');
      const notif = {
        id,
        ...data,
        read: Boolean(data.read),
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('notifications').doc(id).set(notif);
      return notif;
    },

    async listNotifications(userId) {
      const snap = await firestore.collection('notifications').get();
      let list = snap.docs.map((d) => d.data());
      if (userId) list = list.filter((n) => n.userId === userId || n.userId === 'ALL');
      return list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    },

    async markNotificationRead(id) {
      await firestore.collection('notifications').doc(id).set({ read: true }, { merge: true });
      const doc = await firestore.collection('notifications').doc(id).get();
      return doc.exists ? doc.data() : null;
    },

    async createAgentLog(data) {
      const id = data.id || generateId('log');
      const log = {
        id,
        ...data,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('agentLogs').doc(id).set(log);
      return log;
    },

    async listAgentLogs(itemId) {
      /** @type {any} */
      let ref = firestore.collection('agentLogs');
      if (itemId) ref = ref.where('itemId', '==', itemId);
      const snap = await ref.get();
      return snap.docs
        .map((d) => d.data())
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    },

    async saveRecovery(data) {
      const rec = {
        ...data,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('recoveries').doc(data.matchId).set(rec, { merge: true });
      return rec;
    },

    async getRecoveryByMatchId(matchId) {
      const doc = await firestore.collection('recoveries').doc(matchId).get();
      return doc.exists ? doc.data() : null;
    },

    async addDeliveryLog(entry) {
      const id = generateId('dlv');
      const record = { id, ...entry, createdAt: new Date().toISOString() };
      await firestore.collection('deliveryLogs').doc(id).set(record);
      return record;
    },

    async listDeliveryLogs() {
      const snap = await firestore.collection('deliveryLogs').get();
      return snap.docs.map((d) => d.data());
    },

    async addAuditLog(entry) {
      const id = generateId('aud');
      const record = { id, ...entry, createdAt: new Date().toISOString() };
      await firestore.collection('auditLogs').doc(id).set(record);
      return record;
    },

    async listAuditLogs() {
      const snap = await firestore.collection('auditLogs').get();
      return snap.docs
        .map((d) => d.data())
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    },

    async createMessage(data) {
      const id = generateId('msg');
      const msg = {
        id,
        matchId: data.matchId,
        senderId: data.senderId,
        senderRole: data.senderRole,
        senderAlias: data.senderAlias,
        body: data.body,
        createdAt: data.createdAt || new Date().toISOString(),
      };
      await firestore.collection('messages').doc(id).set(msg);
      return msg;
    },

    async listMessagesForMatch(matchId) {
      const snap = await firestore.collection('messages').where('matchId', '==', matchId).get();
      return snap.docs
        .map((d) => d.data())
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    },

    async saveImage(buffer, extension = 'jpg') {
      if (!bucket) return null;
      const filename = `items/${generateId('img')}.${extension}`;
      const file = bucket.file(filename);
      await file.save(buffer, { contentType: `image/${extension === 'jpg' ? 'jpeg' : extension}` });
      await file.makePublic();
      return file.publicUrl();
    },
  };
}
