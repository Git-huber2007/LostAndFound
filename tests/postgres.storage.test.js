import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresStorage } from '../services/storage/postgresStorage.js';

/**
 * Minimal in-memory pg.Pool stub that interprets findit_records parameterized SQL
 * so postgresStorage.js can be verified end-to-end without a live Neon network call.
 */
function createMockPgPool() {
  /** @type {Map<string, { collection: string, id: string, data: any, created_at: string }>} */
  const rows = new Map();
  let ended = false;

  return {
    get ended() {
      return ended;
    },
    async end() {
      ended = true;
    },
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('CREATE TABLE') || q.startsWith('CREATE INDEX')) {
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('DELETE FROM findit_records')) {
        rows.clear();
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('INSERT INTO findit_records')) {
        const [collection, id, jsonStr, createdAt] = params;
        rows.set(`${collection}:${id}`, {
          collection,
          id,
          data: JSON.parse(jsonStr),
          created_at: createdAt,
        });
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('SELECT 1 FROM findit_records WHERE collection =')) {
        const has = [...rows.values()].some((r) => r.collection === 'items');
        return { rows: has ? [{ '?column?': 1 }] : [], rowCount: has ? 1 : 0 };
      }
      if (q.includes('AND id = $2')) {
        const rec = rows.get(`${params[0]}:${params[1]}`);
        return { rows: rec ? [{ data: rec.data }] : [], rowCount: rec ? 1 : 0 };
      }
      if (q.includes("LOWER(data->>'email') = $1")) {
        const found = [...rows.values()].find(
          (r) => r.collection === 'users' && String(r.data.email || '').toLowerCase() === params[0]
        );
        return { rows: found ? [{ data: found.data }] : [], rowCount: found ? 1 : 0 };
      }
      if (q.startsWith('SELECT data FROM findit_records WHERE collection = $1')) {
        const dir = q.includes('ASC') ? 1 : -1;
        const list = [...rows.values()]
          .filter((r) => r.collection === params[0])
          .sort((a, b) => (Date.parse(a.created_at) - Date.parse(b.created_at)) * dir)
          .map((r) => ({ data: r.data }));
        return { rows: list, rowCount: list.length };
      }
      throw new Error(`Unhandled SQL in mock pool: ${q}`);
    },
  };
}

describe('Neon PostgreSQL Storage Adapter', () => {
  it('initializes schema, seeds campus data, and supports full CRUD + inline image storage', async () => {
    const pool = createMockPgPool();
    const store = createPostgresStorage('postgres://user:pass@ep-demo.neon.tech/neondb?sslmode=require', pool);
    assert.equal(store.backend, 'neon-postgres');

    await store.init({ seed: true });
    const seededItems = await store.listItems();
    assert.ok(seededItems.length >= 20, 'Expected 20+ seeded campus items');

    // Users
    const user = await store.createUser({ name: 'Test Neon', email: 'Neon@niat-svyasa.edu.in', role: 'owner' });
    assert.equal((await store.getUserById(user.id)).email, 'neon@niat-svyasa.edu.in');
    assert.equal((await store.getUserByEmail('NEON@niat-svyasa.edu.in')).id, user.id);
    assert.ok((await store.listUsers({ role: 'admin' })).length >= 1);

    // Items + filtering + update
    const item = await store.createItem({
      type: 'LOST',
      title: 'Neon Blue Bottle',
      description: 'Steel bottle',
      category: 'water_bottles',
      location: 'Central Library',
      dateTime: '2026-12-10T10:00:00.000Z',
      reporterId: user.id,
    });
    assert.equal((await store.getItemById(item.id)).title, 'Neon Blue Bottle');
    assert.equal((await store.listItems({ type: 'LOST', category: 'water_bottles', location: 'library', q: 'neon', reporterId: user.id, status: 'REPORTED' })).length, 1);
    const updatedItem = await store.updateItem(item.id, { status: 'POTENTIAL_MATCH' });
    assert.equal(updatedItem.status, 'POTENTIAL_MATCH');
    assert.equal(await store.updateItem('itm_missing', { status: 'ARCHIVED' }), null);

    // Matches
    const match = await store.createMatch({ lostItemId: item.id, foundItemId: 'itm_found_01', score: 92, tier: 'Strong Match', breakdown: { attributes: 90, image: null, location: 100, time: 100 }, reasoning: 'High overlap' });
    assert.equal((await store.getMatchById(match.id)).score, 92);
    assert.equal((await store.findMatchByPair(item.id, 'itm_found_01')).id, match.id);
    assert.ok((await store.listMatchesForItem(item.id)).length >= 1);
    assert.equal((await store.updateMatch(match.id, { status: 'VERIFIED' })).status, 'VERIFIED');

    // Claims
    const claim = await store.createClaim({ matchId: match.id, claimantId: user.id, questions: ['Q1'], hiddenAnswers: ['A1'], flagged: true });
    assert.equal((await store.getClaimById(claim.id)).id, claim.id);
    assert.equal((await store.getClaimByMatchId(match.id)).id, claim.id);
    assert.ok((await store.listClaims({ flagged: true, claimantId: user.id })).length >= 1);
    assert.equal((await store.updateClaim(claim.id, { verdict: 'VERIFIED', flagged: false })).verdict, 'VERIFIED');

    // Notifications, AgentLogs, Recoveries, DeliveryLogs, AuditLogs, Messages
    const notif = await store.createNotification({ userId: user.id, type: 'MATCH_FOUND', message: 'Matched!' });
    assert.ok((await store.listNotifications(user.id)).some((n) => n.id === notif.id));
    assert.equal((await store.markNotificationRead(notif.id)).read, true);

    await store.createAgentLog({ itemId: item.id, agent: 'Matching Agent', status: 'done', summary: 'ok' });
    assert.equal((await store.listAgentLogs(item.id)).length, 1);

    await store.saveRecovery({ matchId: match.id, location: 'Security Desk', pickupCode: '654321', codeAttempts: 2 });
    const rec = await store.getRecoveryByMatchId(match.id);
    assert.equal(rec.pickupCode, '654321');
    assert.equal(rec.codeAttempts, 2);

    await store.addDeliveryLog({ channel: 'email', to: user.email, message: 'Hi' });
    assert.ok((await store.listDeliveryLogs()).length >= 1);

    await store.addAuditLog({ action: 'ARCHIVE_ITEM', targetId: item.id });
    assert.equal((await store.listAuditLogs()).length, 1);

    await store.createMessage({ matchId: match.id, senderId: user.id, senderRole: 'owner', senderAlias: 'Verified Owner', body: 'On my way' });
    assert.equal((await store.listMessagesForMatch(match.id)).length, 1);

    // Serverless inline image encoding
    const dataUrl = await store.saveImage(Buffer.from('abc'), 'jpg');
    assert.equal(dataUrl, 'data:image/jpeg;base64,YWJj');

    await store.reset();
    assert.equal((await store.listItems()).length, 0);
    await store.close();
    assert.equal(pool.ended, true);
  });
});
