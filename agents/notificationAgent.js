import { dispatchNotification, notifyCampusAdmins } from '../services/notifications.js';
import { formatLocalizedNotification } from '../services/i18n.js';
import { emitAgentStep } from '../services/eventBus.js';

/**
 * Notification Agent: notifies owner, finder, and Campus Admin across lifecycle events
 * and logs simulated email/SMS deliveries.
 * @param {{ item: import('../services/types.js').ItemRecord, matches: import('../services/types.js').MatchRecord[], storage: import('../services/types.js').StorageAdapter }} params
 */
export async function notifyMatchesFound({ item, matches, storage }) {
  const start = Date.now();
  await emitAgentStep({
    itemId: item.id,
    agent: 'Notification Agent',
    icon: '🔔',
    status: 'running',
    summary: matches.length
      ? `Sending match alerts to item reporters (${matches.length} candidate(s))...`
      : 'Logging report confirmation notification...',
    storage,
  });

  if (matches.length === 0) {
    await dispatchNotification({
      userId: item.reporterId,
      type: 'ITEM_REPORTED',
      message: `Your ${item.type.toLowerCase()} report "${item.title}" is now live. FindIt Detective will alert you automatically when a match arrives.`,
      link: '#browse',
      storage,
    });
  } else {
    const top = matches[0];
    const lostItem = await storage.getItemById(top.lostItemId);
    const foundItem = await storage.getItemById(top.foundItemId);

    if (lostItem) {
      await dispatchNotification({
        userId: lostItem.reporterId,
        type: 'MATCH_FOUND',
        message: `${top.tier} (${top.score}%) found for "${lostItem.title}"! Review and verify ownership.`,
        link: `#match/${top.id}`,
        storage,
      });
    }
    if (foundItem) {
      await dispatchNotification({
        userId: foundItem.reporterId,
        type: 'MATCH_FOUND',
        message: `Possible owner matched (${top.score}%) for the "${foundItem.title}" you found.`,
        link: `#match/${top.id}`,
        storage,
      });
    }
  }

  await emitAgentStep({
    itemId: item.id,
    agent: 'Notification Agent',
    icon: '🔔',
    status: 'done',
    summary: matches.length
      ? 'Dispatched in-app + simulated email/SMS match notifications to owner and finder.'
      : 'Sent report confirmation notification.',
    durationMs: Date.now() - start,
    storage,
  });
}

/**
 * Dispatches notifications after claim verification verdict.
 * @param {{ claim: import('../services/types.js').ClaimRecord, match: import('../services/types.js').MatchRecord, storage: import('../services/types.js').StorageAdapter, locale?: string }} params
 */
export async function notifyVerificationOutcome({ claim, match, storage, locale = 'en' }) {
  const lostItem = await storage.getItemById(match.lostItemId);
  const foundItem = await storage.getItemById(match.foundItemId);
  const activeLocale = claim.locale || locale;

  if (claim.verdict === 'VERIFIED') {
    await dispatchNotification({
      userId: claim.claimantId,
      type: 'CLAIM_VERIFIED',
      message: formatLocalizedNotification(
        'CLAIM_VERIFIED',
        { title: lostItem?.title || 'your item' },
        activeLocale
      ),
      link: `#recovery/${match.id}`,
      storage,
    });
    if (foundItem) {
      await dispatchNotification({
        userId: foundItem.reporterId,
        type: 'CLAIM_VERIFIED',
        message: `Owner verified for "${foundItem.title}". Handover details are ready.`,
        link: `#recovery/${match.id}`,
        storage,
      });
    }
  } else if (claim.flagged) {
    await notifyCampusAdmins({
      type: 'FRAUD_ALERT',
      message: `Claim ${claim.id} for "${foundItem?.title || match.id}" was ${claim.verdict} (attempts: ${claim.attempts}) and flagged for review.`,
      link: '#admin',
      storage,
    });
  }
}

/**
 * Dispatches notifications when handover is scheduled or confirmed recovered.
 * @param {{ match: import('../services/types.js').MatchRecord, recovery: import('../services/types.js').RecoveryRecord, stage: 'SCHEDULED' | 'RECOVERED', storage: import('../services/types.js').StorageAdapter }} params
 */
export async function notifyRecoveryStage({ match, recovery, stage, storage }) {
  const lostItem = await storage.getItemById(match.lostItemId);
  const foundItem = await storage.getItemById(match.foundItemId);

  if (stage === 'SCHEDULED') {
    const msg = `Handover scheduled for "${lostItem?.title}" at ${recovery.location} (${recovery.selectedSlot}).`;
    if (lostItem) {
      await dispatchNotification({
        userId: lostItem.reporterId,
        type: 'HANDOVER_SCHEDULED',
        message: `${msg} Your pickup code is ready.`,
        link: `#recovery/${match.id}`,
        storage,
      });
    }
    if (foundItem) {
      await dispatchNotification({
        userId: foundItem.reporterId,
        type: 'HANDOVER_SCHEDULED',
        message: msg,
        link: `#recovery/${match.id}`,
        storage,
      });
    }
  } else if (stage === 'RECOVERED') {
    const msg = `"${lostItem?.title}" has been safely RECOVERED at ${recovery.location}!`;
    if (lostItem) {
      await dispatchNotification({
        userId: lostItem.reporterId,
        type: 'ITEM_RECOVERED',
        message: msg,
        link: `#recovery/${match.id}`,
        storage,
      });
    }
    if (foundItem) {
      await dispatchNotification({
        userId: foundItem.reporterId,
        type: 'ITEM_RECOVERED',
        message: `Thank you! ${msg}`,
        link: `#recovery/${match.id}`,
        storage,
      });
    }
    await notifyCampusAdmins({
      type: 'ITEM_RECOVERED',
      message: `Case closed: ${msg}`,
      link: '#admin',
      storage,
    });
  }
}
