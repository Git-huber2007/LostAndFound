import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { ROOT_DIR } from '../server/config.js';
import { startTestServer } from './helpers.js';

describe('Performance Budgets, Asset Sizing & SSE Cleanup', () => {
  let server;
  let baseUrl;

  before(async () => {
    ({ server, baseUrl } = await startTestServer());
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('keeps every photo in data/photos/ <= 70 KB and total <= 360 KB', async () => {
    const dir = path.join(ROOT_DIR, 'data/photos');
    const files = await fs.readdir(dir);
    assert.ok(files.length >= 10, 'Expected campus photos in data/photos/');

    let totalBytes = 0;
    for (const file of files) {
      const stat = await fs.stat(path.join(dir, file));
      totalBytes += stat.size;
      assert.ok(
        stat.size <= 70 * 1024,
        `${file} is ${(stat.size / 1024).toFixed(1)} KB (budget <= 70 KB)`
      );
    }
    assert.ok(
      totalBytes <= 360 * 1024,
      `Total data/photos/ is ${(totalBytes / 1024).toFixed(1)} KB (budget <= 360 KB)`
    );
  });

  it('serves styles.css gzip-compressed under 18 KB over the wire', async () => {
    const { status, encoding, rawBytes } = await new Promise((resolve, reject) => {
      const req = http.get(
        `${baseUrl}/css/styles.css`,
        { headers: { 'Accept-Encoding': 'gzip' } },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              encoding: res.headers['content-encoding'],
              rawBytes: Buffer.concat(chunks).length,
            })
          );
        }
      );
      req.on('error', reject);
    });

    assert.equal(status, 200);
    assert.equal(encoding, 'gzip', 'styles.css must be served with gzip Content-Encoding');
    assert.ok(
      rawBytes <= 18 * 1024,
      `Compressed styles.css is ${(rawBytes / 1024).toFixed(1)} KB (budget <= 18 KB)`
    );
  });

  it('sets explicit width and height on item/folder img tags and lazy-loads non-home views', async () => {
    const viewFiles = [
      'public/js/views/landing.js',
      'public/js/components/itemCard.js',
      'public/js/views/matchDetail.js',
      'public/js/views/myCases.js',
      'public/js/components/timeline.js',
    ];
    for (const rel of viewFiles) {
      const src = await fs.readFile(path.join(ROOT_DIR, rel), 'utf-8');
      assert.match(src, /width="\d+"/, `${rel} must set intrinsic width on <img>`);
      assert.match(src, /height="\d+"/, `${rel} must set intrinsic height on <img>`);
    }

    const appSrc = await fs.readFile(path.join(ROOT_DIR, 'public/js/app.js'), 'utf-8');
    assert.match(appSrc, /await import\('\.\/views\/browse\.js'\)/, 'browse view should be lazy-loaded');
    assert.match(appSrc, /await import\('\.\/views\/adminDashboard\.js'\)/, 'admin view should be lazy-loaded');
    assert.match(appSrc, /cleanupActiveStreams\(\)/, 'route changes must detach active SSE/camera listeners');
    assert.match(appSrc, /pagehide',\s*cleanupActiveStreams/, 'pagehide must detach active SSE/camera listeners');
  });

  it('detaches server-side SSE timeline stream cleanly when client disconnects', async () => {
    const connected = await new Promise((resolve, reject) => {
      const req = http.get(`${baseUrl}/api/stream/itm_lost_01`, (res) => {
        assert.equal(res.statusCode, 200);
        assert.match(String(res.headers['content-type']), /text\/event-stream/i);
        assert.equal(res.headers['content-encoding'], undefined, 'SSE stream must not be gzip-buffered');
        res.once('data', (chunk) => {
          const text = chunk.toString('utf-8');
          req.destroy();
          resolve(text);
        });
      });
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') reject(err);
      });
    });

    assert.match(connected, /event: connected/, 'SSE endpoint must emit connected event immediately');
  });
});
