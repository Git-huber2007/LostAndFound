import { config } from '../server/config.js';
import { createMemoryStorage, setStorage } from '../services/storage/index.js';
import { createApp } from '../server/app.js';

/**
 * Boots an isolated in-memory app on an ephemeral port for a test suite.
 * Disables live Gemini network calls so tests stay deterministic and never hit Free Tier 429s.
 * @returns {Promise<{ server: import('node:http').Server, baseUrl: string, storage: object }>}
 */
export async function startTestServer() {
  process.env.NODE_ENV = 'test';
  config.geminiApiKey = '';
  const storage = createMemoryStorage();
  await storage.init({ seed: true });
  setStorage(storage);

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  return { server, storage, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

/** Seeded campus personas used across the suites. */
export const PERSONAS = {
  owner: { name: 'Aarav Mehta', email: 'aarav.mehta@niat-svyasa.edu.in', role: 'owner' },
  owner2: { name: 'Ananya Sharma', email: 'ananya.sharma@niat-svyasa.edu.in', role: 'owner' },
  finder: { name: 'Rohan Nair', email: 'rohan.nair@niat-svyasa.edu.in', role: 'finder' },
  admin: { name: 'Priya Kulkarni', email: 'security@niat-svyasa.edu.in', role: 'admin' },
  stranger: { name: 'Vikram Rao', email: 'vikram.rao@niat-svyasa.edu.in', role: 'owner' },
};

/**
 * Signs in a persona and returns its session token plus the resolved user record.
 * @param {string} baseUrl
 * @param {{ name: string, email: string, role: string }} persona
 * @returns {Promise<{ token: string, user: object, headers: Record<string, string> }>}
 */
export async function signIn(baseUrl, persona) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(persona),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`login failed: ${JSON.stringify(data)}`);
  return {
    token: data.token,
    user: data.user,
    headers: { Authorization: `Bearer ${data.token}` },
  };
}

/**
 * Convenience wrapper for authenticated JSON requests.
 * @param {string} url
 * @param {{ token?: string, method?: string, body?: object }} options
 */
export async function apiFetch(url, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { res, status: res.status, data };
}
