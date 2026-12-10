import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, signIn, PERSONAS } from './helpers.js';

describe('API Smoke Tests', () => {
  let server;
  let baseUrl;
  let owner;

  before(async () => {
    ({ server, baseUrl } = await startTestServer());
    owner = await signIn(baseUrl, PERSONAS.owner);
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('GET /api/health returns ok status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.status, 'ok');
    assert.equal(data.campus, 'NIAT SVYASA');
  });

  it('GET /api/items returns seeded items and supports filtering', async () => {
    const allRes = await fetch(`${baseUrl}/api/items`);
    const allData = await allRes.json();
    assert.equal(allRes.status, 200);
    assert.equal(allData.items.length, 20);

    const filteredRes = await fetch(`${baseUrl}/api/items?type=FOUND&category=earbuds`);
    const filteredData = await filteredRes.json();
    assert.equal(filteredRes.status, 200);
    assert.ok(filteredData.items.length >= 1);
    assert.equal(filteredData.items[0].category, 'earbuds');
  });

  it('POST /api/items creates a report, runs orchestrator, and finds matches', async () => {
    const res = await fetch(`${baseUrl}/api/items?wait=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...owner.headers },
      body: JSON.stringify({
        type: 'LOST',
        title: 'Black JBL earbuds case with a red sticker',
        description: 'Lost my black JBL wireless earbuds case with red sticker at Central Library.',
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T14:00:00.000Z',
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.item.status, 'POTENTIAL_MATCH');
    assert.ok(data.matches.length >= 1);
    assert.ok(data.matches[0].score >= 70);
  });

  it('POST /api/demo/run?sync=true runs the complete end-to-end recovery journey', async () => {
    const res = await fetch(`${baseUrl}/api/demo/run?sync=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...owner.headers },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    assert.equal(res.status, 201);
    assert.ok(data.matchScore >= 70);
    assert.equal(data.evaluation.verdict, 'VERIFIED');
    assert.equal(data.recovery.status, 'RECOVERED');
  });
});
