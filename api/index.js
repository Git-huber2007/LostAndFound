import { initStorage } from '../services/storage/index.js';
import { createApp } from '../server/app.js';

const app = createApp();
let initPromise = null;

/**
 * Vercel Serverless Function entrypoint for the FindIt Detective Express API.
 * Lazily initializes Neon Postgres (DATABASE_URL) or in-memory storage once per cold start.
 */
export default async function handler(req, res) {
  if (!initPromise) {
    initPromise = initStorage().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return app(req, res);
}
