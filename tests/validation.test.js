import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, signIn, PERSONAS } from './helpers.js';

describe('Input & Image Validation', () => {
  let server;
  let baseUrl;
  let finder;

  before(async () => {
    ({ server, baseUrl } = await startTestServer());
    finder = await signIn(baseUrl, PERSONAS.finder);
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('rejects malformed item payloads with 400', async () => {
    const res = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...finder.headers },
      body: JSON.stringify({
        type: 'INVALID_TYPE',
        title: 'x',
        description: 'short',
        category: 'nonexistent',
        location: '',
        dateTime: 'not-a-date',
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 400);
    assert.equal(data.error, 'Validation failed');
    assert.ok(Array.isArray(data.details) && data.details.length >= 3);
  });

  it('rejects non-image MIME types and spoofed image buffers', async () => {
    // 1. Disallowed MIME type (text/plain)
    const fd1 = new FormData();
    fd1.append('type', 'LOST');
    fd1.append('title', 'Test Phone');
    fd1.append('description', 'Lost my black smartphone near library.');
    fd1.append('category', 'phones');
    fd1.append('location', 'Central Library');
    fd1.append('dateTime', '2026-12-09T10:00:00.000Z');
    fd1.append('image', new Blob(['not an image'], { type: 'text/plain' }), 'evil.txt');

    const res1 = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: finder.headers,
      body: fd1,
    });
    assert.equal(res1.status, 400);

    // 2. Spoofed MIME type (claims image/jpeg, but bytes are plain text)
    const fd2 = new FormData();
    fd2.append('type', 'LOST');
    fd2.append('title', 'Test Phone 2');
    fd2.append('description', 'Lost my black smartphone near library.');
    fd2.append('category', 'phones');
    fd2.append('location', 'Central Library');
    fd2.append('dateTime', '2026-12-09T10:00:00.000Z');
    fd2.append('image', new Blob(['THIS IS NOT A REAL JPEG'], { type: 'image/jpeg' }), 'fake.jpg');

    const res2 = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: finder.headers,
      body: fd2,
    });
    assert.equal(res2.status, 400);
  });

  it('rejects oversized images (> 5 MB)', async () => {
    const bigBuffer = Buffer.alloc(5 * 1024 * 1024 + 512, 0xff);
    bigBuffer[0] = 0xff;
    bigBuffer[1] = 0xd8;
    bigBuffer[2] = 0xff;

    const fd = new FormData();
    fd.append('type', 'LOST');
    fd.append('title', 'Oversized Photo Test');
    fd.append('description', 'Testing rejection of images larger than 5 MB.');
    fd.append('category', 'bags');
    fd.append('location', 'Main Auditorium');
    fd.append('dateTime', '2026-12-09T10:00:00.000Z');
    fd.append('image', new Blob([bigBuffer], { type: 'image/jpeg' }), 'huge.jpg');

    const res = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: finder.headers,
      body: fd,
    });
    assert.equal(res.status, 413);
  });
});
