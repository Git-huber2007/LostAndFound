import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer, signIn, apiFetch, PERSONAS } from './helpers.js';
import { config } from '../server/config.js';

describe('Adversarial Security Proofs', () => {
  let server;
  let baseUrl;
  let owner;
  let finder;
  let stranger;

  before(async () => {
    ({ server, baseUrl } = await startTestServer());
    owner = await signIn(baseUrl, PERSONAS.owner);
    finder = await signIn(baseUrl, PERSONAS.finder);
    stranger = await signIn(baseUrl, PERSONAS.stranger);
  });

  after(async () => {
    process.env.TEST_RATE_LIMIT = '';
    await new Promise((resolve) => server.close(resolve));
  });

  it('rejects an oversized upload (> 5 MB) with 413 Payload Too Large', async () => {
    const oversized = Buffer.alloc(config.maxUploadBytes + 1024, 0xab);
    oversized[0] = 0xff;
    oversized[1] = 0xd8;
    oversized[2] = 0xff;

    const fd = new FormData();
    fd.append('type', 'LOST');
    fd.append('title', 'Oversized Upload Attack');
    fd.append('description', 'Payload exceeding the 5 MB upload ceiling must return 413.');
    fd.append('category', 'bags');
    fd.append('location', 'Central Library');
    fd.append('dateTime', '2026-12-09T10:00:00.000Z');
    fd.append('image', new Blob([oversized], { type: 'image/jpeg' }), 'bomb.jpg');

    const res = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: finder.headers,
      body: fd,
    });
    assert.equal(res.status, 413, 'Oversized upload must be rejected with 413');
  });

  it('rejects renamed Windows PE (.exe) and Linux ELF executables spoofed as image/jpeg with 400', async () => {
    const executables = [
      {
        name: 'payload.jpg',
        bytes: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff]),
      },
      {
        name: 'shell.png',
        bytes: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00]),
      },
    ];

    for (const exe of executables) {
      const fd = new FormData();
      fd.append('type', 'FOUND');
      fd.append('title', 'Renamed Executable Test');
      fd.append('description', 'Uploading a binary executable renamed with an image extension.');
      fd.append('category', 'other');
      fd.append('location', 'Innovation Lab');
      fd.append('dateTime', '2026-12-09T10:00:00.000Z');
      fd.append('image', new Blob([exe.bytes], { type: 'image/jpeg' }), exe.name);

      const res = await fetch(`${baseUrl}/api/items`, {
        method: 'POST',
        headers: finder.headers,
        body: fd,
      });
      assert.equal(res.status, 400, `Renamed executable ${exe.name} must be rejected with 400`);
    }
  });

  it('enforces the API rate limiter with 429 under 200 requests', async () => {
    process.env.TEST_RATE_LIMIT = '1';
    let first429At = -1;
    try {
      for (let i = 1; i <= 150; i++) {
        const res = await fetch(`${baseUrl}/api/items`);
        if (res.status === 429) {
          first429At = i;
          break;
        }
      }
    } finally {
      process.env.TEST_RATE_LIMIT = '';
    }

    assert.ok(
      first429At > 0 && first429At < 200,
      `Expected 429 Too Many Requests under 200 requests, got ${first429At}`
    );
  });

  it('rejects claims and answer submissions attempted by a non-owner (403 / 404)', async () => {
    // 1. Finder (party, not owner) attempting to claim -> 403
    const finderClaim = await apiFetch(`${baseUrl}/api/matches/mtc_seed_01/claim`, {
      method: 'POST',
      token: finder.token,
      body: {},
    });
    assert.equal(finderClaim.status, 403, 'Finder must not claim ownership (403)');

    // 2. Unrelated stranger attempting to claim -> 404 (anti-enumeration)
    const strangerClaim = await apiFetch(`${baseUrl}/api/matches/mtc_seed_01/claim`, {
      method: 'POST',
      token: stranger.token,
      body: {},
    });
    assert.equal(strangerClaim.status, 404, 'Unrelated user must get 404 on claim');

    // 3. Genuine owner creates claim, then finder & stranger try to submit answers -> 404
    const ownerClaim = await apiFetch(`${baseUrl}/api/matches/mtc_seed_01/claim`, {
      method: 'POST',
      token: owner.token,
      body: {},
    });
    assert.equal(ownerClaim.status, 201);
    const claimId = ownerClaim.data.claim.id;

    for (const nonOwner of [finder, stranger]) {
      const hijack = await apiFetch(`${baseUrl}/api/claims/${claimId}/answers`, {
        method: 'POST',
        token: nonOwner.token,
        body: { answers: ['guess 1', 'guess 2', 'guess 3'] },
      });
      assert.equal(hijack.status, 404, 'Non-claimant submitting answers must be rejected with 404');
    }
  });

  it('strips XSS and blocks prototype pollution across every free-text field', async () => {
    // 1. Login name field
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name":"<script>alert(1)</script><b>Kiran</b>","email":"kiran.xss@niat-svyasa.edu.in","role":"owner","__proto__":{"polluted":true}}',
    });
    const loginData = await loginRes.json();
    assert.equal(loginRes.status, 200);
    assert.equal(loginData.user.name, 'Kiran');
    assert.equal(({}).polluted, undefined);

    // 2. Report item free-text fields (title, description, location, hiddenDetails) + __proto__
    const itemRes = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: JSON.stringify(
        JSON.parse(
          '{"type":"FOUND","title":"<script>evil()</script>Blue Notebook","description":"<img src=x onerror=alert(1)>Spiral bound notebook left on desk.","category":"books","location":"<b>Central Library</b>","dateTime":"2026-12-09T10:00:00.000Z","hiddenDetails":"<svg onload=alert(1)>Initials KR inside","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'
        )
      ),
    });
    const itemData = await itemRes.json();
    assert.equal(itemRes.status, 201);
    assert.equal(itemData.item.title, 'Blue Notebook');
    assert.equal(itemData.item.description, 'Spiral bound notebook left on desk.');
    assert.equal(itemData.item.location, 'Central Library');
    assert.equal('hiddenDetails' in itemData.item, false);
    assert.equal(({}).polluted, undefined);

    // 3. Pure-XSS title that becomes empty after sanitization is rejected with 400
    const emptyAfterXss = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: JSON.stringify({
        type: 'LOST',
        title: '<script>alert(1)</script>',
        description: 'Valid description text long enough to pass.',
        category: 'books',
        location: 'Central Library',
        dateTime: '2026-12-09T10:00:00.000Z',
      }),
    });
    assert.equal(emptyAfterXss.status, 400, 'Pure-script title must fail validation with 400');

    // 4. PATCH item edit free-text fields
    const patchRes = await fetch(`${baseUrl}/api/items/${itemData.item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
      body: '{"title":"<script>x()</script>Updated Notebook","description":"<b>Updated clean text here</b>","__proto__":{"polluted":true}}',
    });
    const patchData = await patchRes.json();
    assert.equal(patchRes.status, 200);
    assert.equal(patchData.item.title, 'Updated Notebook');
    assert.equal(patchData.item.description, 'Updated clean text here');
    assert.equal(({}).polluted, undefined);

    // 5. Masked match message body
    const msgRes = await fetch(`${baseUrl}/api/matches/mtc_seed_05/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...owner.headers },
      body: '{"body":"<script>steal()</script><img src=x onerror=1>Meet at Security Desk","__proto__":{"polluted":true}}',
    });
    const msgData = await msgRes.json();
    assert.equal(msgRes.status, 201);
    assert.equal(msgData.message.body, 'Meet at Security Desk');
    assert.equal(({}).polluted, undefined);
  });

  it('rejects forged JWTs (alg=none, wrong secret, tampered role, expired) with 401', async () => {
    // 1. Classic JWT with alg: "none"
    const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const algNonePayload = Buffer.from(
      JSON.stringify({ sub: 'usr_admin_1', role: 'admin', exp: Date.now() + 60000 })
    ).toString('base64url');
    const algNoneJwt = `${algNoneHeader}.${algNonePayload}.`;

    // 2. HS256 JWT signed with an attacker-chosen secret
    const hsHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const hsSig = crypto
      .createHmac('sha256', 'attacker-wrong-secret')
      .update(`${hsHeader}.${algNonePayload}`)
      .digest('base64url');
    const wrongSecretJwt = `${hsHeader}.${algNonePayload}.${hsSig}`;

    // 3. Native format token signed with wrong secret
    const nativeWrongSig = crypto
      .createHmac('sha256', 'wrong-secret')
      .update(algNonePayload)
      .digest('base64url');
    const forgedNative = `${algNonePayload}.${nativeWrongSig}`;

    // 4. Expired token signed with the real secret
    const expiredBody = Buffer.from(
      JSON.stringify({ sub: 'usr_admin_1', role: 'admin', exp: Date.now() - 10000 })
    ).toString('base64url');
    const expiredSig = crypto
      .createHmac('sha256', config.sessionSecret)
      .update(expiredBody)
      .digest('base64url');
    const expiredToken = `${expiredBody}.${expiredSig}`;

    // 5. Tampered payload on a valid owner token (role flipped to admin)
    const [, realSig] = owner.token.split('.');
    const tamperedToken = `${algNonePayload}.${realSig}`;

    for (const badToken of [algNoneJwt, wrongSecretJwt, forgedNative, expiredToken, tamperedToken, 'not-a-token']) {
      const res = await fetch(`${baseUrl}/api/admin/stats`, {
        headers: { Authorization: `Bearer ${badToken}` },
      });
      assert.equal(res.status, 401, `Forged/expired token must be rejected with 401 (got ${res.status})`);
    }
  });
});
