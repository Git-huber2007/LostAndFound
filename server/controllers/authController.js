import { getStorage } from '../../services/storage/index.js';
import { issueToken } from '../middleware/auth.js';
import { config } from '../config.js';

/**
 * Resolves the role the server is willing to grant for an email address.
 * The `admin` role is granted only to allowlisted campus security addresses, so a
 * client cannot escalate itself by posting `role: "admin"`.
 * @param {string} email
 * @param {string} requestedRole
 * @returns {'owner' | 'finder' | 'admin'}
 */
function resolveRole(email, requestedRole) {
  const isAllowlistedAdmin = config.adminEmails.includes(String(email).toLowerCase());
  if (requestedRole === 'admin') {
    return isAllowlistedAdmin ? 'admin' : 'owner';
  }
  return isAllowlistedAdmin ? 'admin' : requestedRole;
}

/**
 * POST /api/auth/login
 * Campus sign-in. Issues a signed session token whose role is decided server-side.
 *
 * Note: this is deliberately passwordless for the campus demo, but it no longer lets a
 * caller mutate an existing account. Previously, posting a known email with a new name
 * and role overwrote that user's record -- an account takeover with no credential at all.
 */
export async function login(req, res, next) {
  try {
    const storage = getStorage();
    const { name, email, role } = req.body;
    const existing = await storage.getUserByEmail(email);

    // An existing account keeps its stored identity and role; sign-in never rewrites it.
    const user = existing || (await storage.createUser({ name, email, role: resolveRole(email, role) }));

    res.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      token: issueToken(user),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/auth/me
 * Returns the user bound to the presented session token (source of truth for the client).
 */
export async function getCurrentUser(req, res) {
  res.json({ user: req.user });
}
