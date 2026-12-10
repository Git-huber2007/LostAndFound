import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { config, ITEM_STATUS } from '../server/config.js';
import { generateHandoverPlanWithGemini } from '../services/gemini.js';
import { emitAgentStep } from '../services/eventBus.js';
import { notifyRecoveryStage } from './notificationAgent.js';

/**
 * Generates a 6-digit numeric pickup code.
 * @returns {string}
 */
export function generatePickupCode() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Compares a submitted pickup code against the stored one without leaking
 * length or prefix information through timing.
 * @param {string} submitted
 * @param {string} expected
 * @returns {boolean}
 */
function codesMatch(submitted, expected) {
  const a = Buffer.from(String(submitted ?? '').trim());
  const b = Buffer.from(String(expected ?? '').trim());
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Recovery Agent (Step 1): after VERIFIED, proposes a Security Desk handover plan
 * with 3 time slots, generates a 6-digit pickup code + QR code, and reveals contacts.
 *
 * @param {{ match: import('../services/types.js').MatchRecord, storage: import('../services/types.js').StorageAdapter }} params
 */
export async function prepareRecoveryPlan({ match, storage }) {
  const start = Date.now();
  const lostItem = await storage.getItemById(match.lostItemId);
  const foundItem = await storage.getItemById(match.foundItemId);

  const existing = await storage.getRecoveryByMatchId(match.id);
  if (existing) {
    return attachContacts(existing, lostItem, foundItem, storage);
  }

  if (lostItem) {
    await emitAgentStep({
      itemId: lostItem.id,
      agent: 'Recovery Agent',
      icon: '🤝',
      status: 'running',
      summary: 'Preparing safe Security Desk handover slots, 6-digit pickup code, and QR code...',
      storage,
    });
  }

  const plan = await generateHandoverPlanWithGemini(lostItem, foundItem);
  const pickupCode = generatePickupCode();
  const qrPayload = JSON.stringify({
    app: 'FindIt Detective',
    matchId: match.id,
    pickupCode,
    location: plan.location,
  });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 220,
    margin: 2,
    color: { dark: '#1E1B4B', light: '#FFFFFF' },
  });

  const recovery = await storage.saveRecovery({
    matchId: match.id,
    location: plan.location,
    proposedSlots: plan.proposedSlots,
    selectedSlot: null,
    pickupCode,
    qrDataUrl,
    instructions: plan.instructions,
    status: 'PROPOSED',
    codeAttempts: 0,
  });

  if (lostItem) {
    await emitAgentStep({
      itemId: lostItem.id,
      agent: 'Recovery Agent',
      icon: '🤝',
      status: 'done',
      summary: `Handover plan ready at ${recovery.location} with 3 time slots and pickup code.`,
      details: { location: recovery.location, slots: recovery.proposedSlots },
      durationMs: Date.now() - start,
      storage,
    });
  }

  return attachContacts(recovery, lostItem, foundItem, storage);
}

/**
 * Recovery Agent (Step 2): schedules the selected handover time slot.
 * @param {{ matchId: string, selectedSlot: string, storage: import('../services/types.js').StorageAdapter }} params
 */
export async function scheduleHandover({ matchId, selectedSlot, storage }) {
  const match = await storage.getMatchById(matchId);
  if (!match) {
    /** @type {Error & { statusCode?: number }} */
    const err = new Error('Match not found');
    err.statusCode = 404;
    throw err;
  }

  if (![ITEM_STATUS.VERIFIED, ITEM_STATUS.HANDOVER_SCHEDULED, ITEM_STATUS.RECOVERED].includes(match.status)) {
    /** @type {Error & { statusCode?: number }} */
    const err = new Error('Ownership must be VERIFIED before scheduling handover.');
    err.statusCode = 400;
    throw err;
  }

  let recovery = await storage.getRecoveryByMatchId(matchId);
  if (!recovery) {
    recovery = await prepareRecoveryPlan({ match, storage });
  }

  const updated = await storage.saveRecovery({
    ...recovery,
    selectedSlot,
    status: ITEM_STATUS.HANDOVER_SCHEDULED,
  });

  await storage.updateMatch(matchId, { status: ITEM_STATUS.HANDOVER_SCHEDULED });
  await storage.updateItem(match.lostItemId, { status: ITEM_STATUS.HANDOVER_SCHEDULED });
  await storage.updateItem(match.foundItemId, { status: ITEM_STATUS.HANDOVER_SCHEDULED });

  await emitAgentStep({
    itemId: match.lostItemId,
    agent: 'Recovery Agent',
    icon: '🤝',
    status: 'done',
    summary: `Handover scheduled for ${selectedSlot} at ${updated.location}.`,
    details: { selectedSlot, location: updated.location },
    storage,
  });

  await notifyRecoveryStage({ match, recovery: updated, stage: 'SCHEDULED', storage });

  const lostItem = await storage.getItemById(match.lostItemId);
  const foundItem = await storage.getItemById(match.foundItemId);
  return attachContacts(updated, lostItem, foundItem, storage);
}

/**
 * Recovery Agent (Step 3): verifies the 6-digit pickup code and marks the item RECOVERED.
 * @param {{ matchId: string, pickupCode: string, storage: import('../services/types.js').StorageAdapter }} params
 */
export async function confirmHandover({ matchId, pickupCode, storage }) {
  const match = await storage.getMatchById(matchId);
  if (!match) {
    /** @type {Error & { statusCode?: number }} */
    const err = new Error('Match not found');
    err.statusCode = 404;
    throw err;
  }

  const recovery = await storage.getRecoveryByMatchId(matchId);
  if (!recovery) {
    /** @type {Error & { statusCode?: number }} */
    const err = new Error('No recovery plan found for this match');
    err.statusCode = 404;
    throw err;
  }

  const attempts = recovery.codeAttempts || 0;
  if (attempts >= config.maxPickupCodeAttempts) {
    /** @type {Error & { statusCode?: number }} */
    const err = new Error(
      'This handover is locked after too many incorrect pickup codes. Please complete it in person at the Security Desk.'
    );
    err.statusCode = 423;
    throw err;
  }

  if (!codesMatch(pickupCode, recovery.pickupCode)) {
    await storage.saveRecovery({ ...recovery, codeAttempts: attempts + 1 });
    /** @type {Error & { statusCode?: number }} */
    const err = new Error(
      `Invalid 6-digit pickup code. ${config.maxPickupCodeAttempts - attempts - 1} attempt(s) remaining.`
    );
    err.statusCode = 400;
    throw err;
  }

  const updated = await storage.saveRecovery({
    ...recovery,
    status: ITEM_STATUS.RECOVERED,
    confirmedAt: new Date().toISOString(),
    codeAttempts: 0,
  });

  await storage.updateMatch(matchId, { status: ITEM_STATUS.RECOVERED });
  await storage.updateItem(match.lostItemId, { status: ITEM_STATUS.RECOVERED });
  await storage.updateItem(match.foundItemId, { status: ITEM_STATUS.RECOVERED });

  await emitAgentStep({
    itemId: match.lostItemId,
    agent: 'Recovery Agent',
    icon: '🎉',
    status: 'done',
    summary: `Pickup code verified! Item safely RECOVERED at ${updated.location}.`,
    details: { status: ITEM_STATUS.RECOVERED, confirmedAt: updated.confirmedAt },
    storage,
  });

  await notifyRecoveryStage({ match, recovery: updated, stage: 'RECOVERED', storage });

  const lostItem = await storage.getItemById(match.lostItemId);
  const foundItem = await storage.getItemById(match.foundItemId);
  return attachContacts(updated, lostItem, foundItem, storage);
}

/**
 * Reveals owner & finder contact details only after verification.
 * @param {import('../services/types.js').RecoveryRecord} recovery
 * @param {import('../services/types.js').ItemRecord | null} lostItem
 * @param {import('../services/types.js').ItemRecord | null} foundItem
 * @param {import('../services/types.js').StorageAdapter} storage
 */
async function attachContacts(recovery, lostItem, foundItem, storage) {
  const owner = lostItem ? await storage.getUserById(lostItem.reporterId) : null;
  const finder = foundItem ? await storage.getUserById(foundItem.reporterId) : null;
  return {
    ...recovery,
    contacts: {
      owner: owner ? { name: owner.name, email: owner.email } : null,
      finder: finder ? { name: finder.name, email: finder.email } : null,
    },
  };
}
