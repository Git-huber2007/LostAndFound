import crypto from 'node:crypto';
import { config } from '../config.js';
import { getStorage } from '../../services/storage/index.js';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

/**
 * Base64url helpers (tokens travel in an Authorization header).
 * @param {string | Buffer} input
 */
function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

/**
 * Computes the HMAC-SHA256 signature for a token payload.
 * @param {string} payload
 * @returns {string}
 */
function sign(payload) {
  return crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
}

/**
 * Issues a stateless signed session token binding a user id + server-decided role.
 * The role is NEVER taken from the request body; it comes from the stored user record.
 * @param {{ id: string, role: string }} user
 * @returns {string}
 */
export function issueToken(user) {
  const body = b64url(
    JSON.stringify({ sub: user.id, role: user.role, exp: Date.now() + TOKEN_TTL_MS })
  );
  return `${body}.${sign(body)}`;
}

/**
 * Verifies a session token's signature and expiry in constant time.
 * @param {string} token
 * @returns {{ sub: string, role: string, exp: number } | null}
 */
export function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;

  const expected = Buffer.from(sign(body));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    return null;
  }

  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (!claims.sub || typeof claims.exp !== 'number' || claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

/**
 * Reads a bearer token from the request and resolves the live user record.
 * Role is re-read from storage so a revoked/downgraded role takes effect immediately.
 * @param {import('express').Request} req
 */
async function resolveUser(req) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const claims = verifyToken(token);
  if (!claims) return null;

  const user = await getStorage().getUserById(claims.sub);
  if (!user) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

/**
 * Populates req.user when a valid token is present; never rejects.
 */
export async function optionalAuth(req, _res, next) {
  try {
    req.user = await resolveUser(req);
  } catch {
    req.user = null;
  }
  next();
}

/**
 * Rejects the request with 401 unless a valid session token is present.
 */
export async function requireAuth(req, res, next) {
  try {
    req.user = await resolveUser(req);
  } catch {
    req.user = null;
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Sign in to continue.' });
  }
  next();
}

/**
 * Rejects the request with 403 unless the authenticated user holds one of the roles.
 * @param {...string} roles
 */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Sign in to continue.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have access to this area.' });
    }
    next();
  };
}

/**
 * Authorizes access to a match: only the owner (lost reporter), the finder (found reporter),
 * the active claimant, or a campus admin may read or act on it.
 * @param {{ match: object, user: object, storage: object }} params
 * @returns {Promise<{ allowed: boolean, isOwner: boolean, isFinder: boolean, isAdmin: boolean }>}
 */
export async function authorizeMatchParty({ match, user, storage }) {
  const isAdmin = user?.role === 'admin';
  const [lostItem, foundItem, claim] = await Promise.all([
    storage.getItemById(match.lostItemId),
    storage.getItemById(match.foundItemId),
    storage.getClaimByMatchId(match.id),
  ]);

  const isOwner = Boolean(user && lostItem && lostItem.reporterId === user.id);
  const isFinder = Boolean(user && foundItem && foundItem.reporterId === user.id);
  const isClaimant = Boolean(user && claim && claim.claimantId === user.id);

  return {
    allowed: isAdmin || isOwner || isFinder || isClaimant,
    isOwner: isOwner || isClaimant,
    isFinder,
    isAdmin,
    lostItem,
    foundItem,
    claim,
  };
}
