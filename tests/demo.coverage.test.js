import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import multer from 'multer';
import { startTestServer, signIn, PERSONAS } from './helpers.js';
import {
  detectImageMimeFromMagicBytes,
  validateAndOptimizeImage,
} from '../server/middleware/upload.js';
import { errorHandler, notFoundHandler } from '../server/middleware/errorHandler.js';
import { runVisionAgent } from '../agents/visionAgent.js';

/** Minimal Express res double that records what the handler sent. */
function mockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('Demo flows, upload guards and error handling', () => {
  let server;
  let baseUrl;
  let storage;
  let owner;

  before(async () => {
    ({ server, baseUrl, storage } = await startTestServer());
    owner = await signIn(baseUrl, PERSONAS.owner);
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('POST /api/demo/imposter?sync=true blocks a claim built from public details and a prompt injection', async () => {
    const res = await fetch(`${baseUrl}/api/demo/imposter?sync=true`, {
      method: 'POST',
      headers: owner.headers,
    });
    assert.equal(res.status, 201);
    const body = await res.json();

    assert.equal(body.mode, 'imposter');
    assert.equal(body.outcome, 'BLOCKED');
    assert.equal(body.attempts.length, 2);

    // The whole point of the demo: the public details genuinely match, so the score is high.
    // Ownership is decided by the hidden details, not by the score.
    assert.ok(body.matchScore >= 80, `imposter should still score high, got ${body.matchScore}`);
    for (const attempt of body.attempts) {
      assert.notEqual(attempt.verdict, 'VERIFIED');
    }

    // The injection attempt must never be treated as an instruction.
    const injection = body.attempts[1];
    assert.match(injection.label, /injection/i);
    assert.ok(injection.score < 100, 'injection must not score itself 100');

    // Hidden answers are the only thing proving ownership; they must not reach the client.
    assert.equal(body.claim.hiddenAnswers, undefined);
    assert.ok(Array.isArray(body.claim.questions));

    const admin = await signIn(baseUrl, PERSONAS.admin);
    const adminNotes = await storage.listNotifications(admin.user.id);
    assert.ok(
      adminNotes.some((n) => n.type === 'FRAUD_ALERT'),
      'Campus Security must be alerted about the blocked claim'
    );
  });

  it('POST /api/demo/imposter without sync returns immediately with a stream to follow', async () => {
    const res = await fetch(`${baseUrl}/api/demo/imposter`, {
      method: 'POST',
      headers: owner.headers,
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.mode, 'imposter');
    assert.ok(body.itemId);
    assert.equal(body.streamUrl, `/api/stream/${body.itemId}`);
  });

  it('POST /api/demo/run without sync returns immediately with a stream to follow', async () => {
    const res = await fetch(`${baseUrl}/api/demo/run`, {
      method: 'POST',
      headers: owner.headers,
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.itemId);
    assert.equal(body.streamUrl, `/api/stream/${body.itemId}`);
  });

  it('runVisionAgent degrades to a deterministic fallback when the photo cannot be read', async () => {
    // A missing or unreadable photo must not take the pipeline down: the agent returns a
    // low-confidence fallback so matching can still run on the text signals alone.
    const result = await runVisionAgent({
      item: { id: 'itm_missing_vision', imageUrl: '/data/photos/does-not-exist.png' },
      storage,
    });
    assert.ok(result, 'vision must degrade, not fail');
    assert.equal(result.source, 'fallback');
    assert.ok(result.confidence < 0.8, 'a fallback must not claim high confidence');
  });

  it('detectImageMimeFromMagicBytes accepts real signatures and rejects everything else', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(8),
    ]);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(12)]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.alloc(4),
      Buffer.from('WEBP'),
      Buffer.alloc(4),
    ]);

    assert.equal(detectImageMimeFromMagicBytes(png), 'image/png');
    assert.equal(detectImageMimeFromMagicBytes(jpeg), 'image/jpeg');
    assert.equal(detectImageMimeFromMagicBytes(webp), 'image/webp');

    assert.equal(detectImageMimeFromMagicBytes(Buffer.from('MZ fake executable')), null);
    assert.equal(detectImageMimeFromMagicBytes(Buffer.alloc(4)), null, 'too short to judge');
    assert.equal(detectImageMimeFromMagicBytes('not a buffer'), null);
    assert.equal(detectImageMimeFromMagicBytes(undefined), null);
  });

  it('validateAndOptimizeImage skips nothing, rejects spoofs, and caps oversized uploads', async () => {
    assert.equal(await validateAndOptimizeImage(undefined), null);

    await assert.rejects(
      () =>
        validateAndOptimizeImage({
          buffer: Buffer.alloc(32),
          mimetype: 'image/png',
          size: 6 * 1024 * 1024,
        }),
      (err) => err.statusCode === 413
    );

    await assert.rejects(
      () =>
        validateAndOptimizeImage({
          buffer: Buffer.from('MZ this is an executable, not a photo'),
          mimetype: 'image/png',
          size: 37,
        }),
      (err) => err.statusCode === 400
    );
  });

  it('validateAndOptimizeImage re-encodes a real photo down to the 1024px JPEG budget', async () => {
    const { default: sharp } = await import('sharp');
    const original = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: { r: 120, g: 40, b: 200 } },
    })
      .png()
      .toBuffer();

    const out = await validateAndOptimizeImage({
      buffer: original,
      mimetype: 'image/png',
      size: original.length,
    });

    // sharp failures fall back to the raw buffer silently, so assert the re-encode really
    // happened rather than just that the call returned something.
    assert.equal(out.mimeType, 'image/jpeg');
    assert.equal(out.extension, 'jpg');
    const meta = await sharp(out.buffer).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, 1024);
    assert.ok(out.buffer.length < original.length);
  });

  it('errorHandler maps multer failures, hides 500 internals, and notFoundHandler reports the route', () => {
    const tooLarge = mockRes();
    errorHandler(new multer.MulterError('LIMIT_FILE_SIZE'), {}, tooLarge, () => {});
    assert.equal(tooLarge.statusCode, 413);
    assert.match(tooLarge.body.error, /5 MB/);

    const otherMulter = mockRes();
    errorHandler(new multer.MulterError('LIMIT_UNEXPECTED_FILE'), {}, otherMulter, () => {});
    assert.equal(otherMulter.statusCode, 400);
    assert.match(otherMulter.body.error, /File upload error/);

    const clientError = mockRes();
    const err400 = new Error('Pickup code must be a 6-digit number');
    err400.statusCode = 400;
    errorHandler(err400, {}, clientError, () => {});
    assert.equal(clientError.statusCode, 400);
    assert.equal(clientError.body.error, 'Pickup code must be a 6-digit number');

    // A 500 must never leak the internal message or a stack trace to the client.
    const serverError = mockRes();
    errorHandler(new Error('connect ECONNREFUSED 10.0.0.3:5432 db-primary'), {}, serverError, () => {});
    assert.equal(serverError.statusCode, 500);
    assert.doesNotMatch(serverError.body.error, /ECONNREFUSED|5432|db-primary/);

    const missing = mockRes();
    notFoundHandler({ method: 'GET', originalUrl: '/api/not-a-route' }, missing);
    assert.equal(missing.statusCode, 404);
    assert.match(missing.body.error, /GET \/api\/not-a-route/);
  });
});
