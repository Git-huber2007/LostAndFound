import { getStorage } from '../../services/storage/index.js';
import {
  prepareRecoveryPlan,
  scheduleHandover,
  confirmHandover,
} from '../../agents/recoveryAgent.js';
import { authorizeMatchParty } from '../middleware/auth.js';
import { ITEM_STATUS } from '../config.js';

const RELEASABLE_STATUSES = [
  ITEM_STATUS.VERIFIED,
  ITEM_STATUS.HANDOVER_SCHEDULED,
  ITEM_STATUS.RECOVERED,
];

/**
 * Loads a match, checks the caller is a party to it, and checks ownership was verified.
 * Returns the party descriptor, or sends the response and returns null.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function gateRecovery(req, res) {
  const storage = getStorage();
  const match = await storage.getMatchById(req.params.matchId);
  if (!match) {
    res.status(404).json({ error: 'Match not found' });
    return null;
  }

  const party = await authorizeMatchParty({ match, user: req.user, storage });
  if (!party.allowed) {
    res.status(404).json({ error: 'Match not found' });
    return null;
  }

  if (!RELEASABLE_STATUSES.includes(match.status)) {
    res.status(403).json({
      error: 'Recovery details and contacts are only revealed after ownership verification.',
    });
    return null;
  }

  return { storage, match, party };
}

/**
 * Hides the pickup code and QR from anyone but the verified owner (and campus admins).
 * The finder's job is to check the code the owner presents, not to read it from the API.
 * @param {object} recovery
 * @param {{ isOwner: boolean, isAdmin: boolean }} party
 */
function scopeRecoveryToViewer(recovery, party) {
  if (party.isOwner || party.isAdmin) return recovery;
  const { pickupCode: _code, qrDataUrl: _qr, ...rest } = recovery;
  return { ...rest, pickupCode: null, qrDataUrl: null };
}

/**
 * GET /api/recovery/:matchId
 * Returns the handover plan and revealed contacts for a verified match.
 * The pickup code and QR are released to the owner only.
 */
export async function getRecovery(req, res, next) {
  try {
    const gate = await gateRecovery(req, res);
    if (!gate) return;

    const recovery = await prepareRecoveryPlan({ match: gate.match, storage: gate.storage });
    res.json({
      recovery: scopeRecoveryToViewer(recovery, gate.party),
      viewerRole: gate.party.isAdmin ? 'admin' : gate.party.isOwner ? 'owner' : 'finder',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/recovery/:matchId/schedule
 * Locks in a handover time slot at the campus Security Desk.
 */
export async function scheduleRecovery(req, res, next) {
  try {
    const gate = await gateRecovery(req, res);
    if (!gate) return;

    const recovery = await scheduleHandover({
      matchId: req.params.matchId,
      selectedSlot: req.body.selectedSlot,
      storage: gate.storage,
    });
    res.json({ recovery: scopeRecoveryToViewer(recovery, gate.party) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/recovery/:matchId/confirm
 * Confirms handover with the 6-digit pickup code and transitions the item to RECOVERED.
 */
export async function confirmRecovery(req, res, next) {
  try {
    const gate = await gateRecovery(req, res);
    if (!gate) return;

    const recovery = await confirmHandover({
      matchId: req.params.matchId,
      pickupCode: req.body.pickupCode,
      storage: gate.storage,
    });
    res.json({ recovery: scopeRecoveryToViewer(recovery, gate.party) });
  } catch (err) {
    next(err);
  }
}
