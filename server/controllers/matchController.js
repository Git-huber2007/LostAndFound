import { getStorage } from '../../services/storage/index.js';
import {
  initiateClaimVerification,
  sanitizeClaimForClient,
} from '../../agents/verificationAgent.js';
import { sanitizeItemForPublic } from '../middleware/security.js';
import { authorizeMatchParty, verifyToken } from '../middleware/auth.js';
import { subscribeItemStream, broadcastSSE } from '../../services/eventBus.js';
import { normalizeLocale } from '../../services/i18n.js';
import { ITEM_STATUS } from '../config.js';

const VERIFIED_STATES = new Set([
  ITEM_STATUS.VERIFIED,
  ITEM_STATUS.HANDOVER_SCHEDULED,
  ITEM_STATUS.RECOVERED,
]);

function maskMessage(msg, viewerId) {
  return {
    id: msg.id,
    matchId: msg.matchId,
    senderRole: msg.senderRole,
    senderAlias: msg.senderAlias,
    body: msg.body,
    createdAt: msg.createdAt,
    isMine: Boolean(viewerId && msg.senderId === viewerId),
  };
}

function resolveSenderIdentity(party) {
  if (party.isAdmin) return { senderRole: 'admin', senderAlias: 'Campus Security Desk' };
  if (party.isOwner) return { senderRole: 'owner', senderAlias: 'Verified Owner' };
  return { senderRole: 'finder', senderAlias: 'Campus Finder' };
}

/**
 * GET /api/matches/:id
 * Returns side-by-side comparison details for a match.
 * Readable only by the owner, the finder, the claimant, or a campus admin -- a match
 * exposes two reports plus (once verified) both parties' contact details.
 */
export async function getMatchById(req, res, next) {
  try {
    const storage = getStorage();
    const match = await storage.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const party = await authorizeMatchParty({ match, user: req.user, storage });
    if (!party.allowed) {
      // 404, not 403: confirming a match exists is itself a disclosure.
      return res.status(404).json({ error: 'Match not found' });
    }

    const { lostItem, foundItem, claim } = party;
    const recovery = await storage.getRecoveryByMatchId(match.id);

    const isVerified = [
      ITEM_STATUS.VERIFIED,
      ITEM_STATUS.HANDOVER_SCHEDULED,
      ITEM_STATUS.RECOVERED,
    ].includes(match.status);

    let safeRecovery = null;
    if (isVerified && recovery) {
      const [owner, finder] = await Promise.all([
        lostItem ? storage.getUserById(lostItem.reporterId) : null,
        foundItem ? storage.getUserById(foundItem.reporterId) : null,
      ]);
      safeRecovery = {
        ...recovery,
        // The pickup code is the owner's proof of identity at the desk. Only the owner
        // sees it; the finder/admin verifies the code the owner presents.
        pickupCode: party.isOwner || party.isAdmin ? recovery.pickupCode : null,
        qrDataUrl: party.isOwner || party.isAdmin ? recovery.qrDataUrl : null,
        contacts: {
          owner: owner ? { name: owner.name, email: owner.email } : null,
          finder: finder ? { name: finder.name, email: finder.email } : null,
        },
      };
    }

    res.json({
      match,
      lostItem: sanitizeItemForPublic(lostItem),
      foundItem: sanitizeItemForPublic(foundItem),
      claim: sanitizeClaimForClient(claim),
      recovery: safeRecovery,
      viewerRole: party.isAdmin ? 'admin' : party.isOwner ? 'owner' : 'finder',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/matches/:id/claim
 * Initiates ownership verification and returns questions ONLY (never hidden answers).
 * Only the person who filed the lost report (or an admin acting for them) may claim.
 */
export async function claimMatch(req, res, next) {
  try {
    const storage = getStorage();
    const match = await storage.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    // Non-parties get 404 (the match's existence is itself private); a party who is not
    // the owner gets an explicit 403 so the finder sees a useful message.
    const party = await authorizeMatchParty({ match, user: req.user, storage });
    if (!party.allowed) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const lostItem = party.lostItem;
    const isLostReporter = Boolean(lostItem && lostItem.reporterId === req.user.id);
    if (!isLostReporter && req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Only the person who filed this lost report can claim the item.' });
    }

    const claim = await initiateClaimVerification({
      match,
      claimantId: lostItem?.reporterId || req.user.id,
      storage,
      locale: normalizeLocale(req.get('accept-language')),
    });

    res.status(201).json({
      claim: sanitizeClaimForClient(claim),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/matches/:id/messages
 * Returns masked handover messages for a verified match (owner, finder, or admin only).
 * Returns 404 to non-parties so match existence is never disclosed.
 */
export async function listMatchMessages(req, res, next) {
  try {
    const storage = getStorage();
    const match = await storage.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const party = await authorizeMatchParty({ match, user: req.user, storage });
    if (!party.allowed) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (!VERIFIED_STATES.has(match.status)) {
      return res
        .status(403)
        .json({ error: 'Masked messaging unlocks only after ownership is verified.' });
    }

    const raw = await storage.listMessagesForMatch(match.id);
    const { senderRole } = resolveSenderIdentity(party);
    res.json({
      messages: raw.map((m) => maskMessage(m, req.user.id)),
      viewerRole: senderRole,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/matches/:id/messages
 * Posts an XSS-sanitized masked message to a verified match and broadcasts it live via SSE.
 */
export async function postMatchMessage(req, res, next) {
  try {
    const storage = getStorage();
    const match = await storage.getMatchById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const party = await authorizeMatchParty({ match, user: req.user, storage });
    if (!party.allowed) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (!VERIFIED_STATES.has(match.status)) {
      return res
        .status(403)
        .json({ error: 'Masked messaging unlocks only after ownership is verified.' });
    }

    const { senderRole, senderAlias } = resolveSenderIdentity(party);
    const created = await storage.createMessage({
      matchId: match.id,
      senderId: req.user.id,
      senderRole,
      senderAlias,
      body: req.body.body,
    });

    // Broadcast masked message (never includes senderId or personal email/name)
    broadcastSSE(`match:${match.id}`, 'match_message', maskMessage(created, null));

    res.status(201).json({
      message: maskMessage(created, req.user.id),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/matches/:id/messages/stream
 * Party-scoped SSE stream for live masked messages using the shared eventBus.
 * Accepts Bearer header or ?token= query param (required for browser EventSource).
 */
export async function streamMatchMessages(req, res) {
  const storage = getStorage();
  const authHeader = req.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearer || String(req.query.token || '').trim();
  const claims = verifyToken(token);
  const user = claims ? await storage.getUserById(claims.sub) : null;

  if (!user) {
    return res.status(401).json({ error: 'Sign in to continue.' });
  }

  const match = await storage.getMatchById(req.params.id);
  if (!match) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const party = await authorizeMatchParty({ match, user, storage });
  if (!party.allowed) {
    return res.status(404).json({ error: 'Match not found' });
  }

  if (!VERIFIED_STATES.has(match.status)) {
    return res
      .status(403)
      .json({ error: 'Masked messaging unlocks only after ownership is verified.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ matchId: match.id })}\n\n`);

  const unsubscribe = subscribeItemStream(`match:${match.id}`, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
      unsubscribe();
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
