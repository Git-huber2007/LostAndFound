import { getStorage } from '../../services/storage/index.js';
import {
  evaluateClaimSubmission,
  sanitizeClaimForClient,
} from '../../agents/verificationAgent.js';
import { notifyVerificationOutcome } from '../../agents/notificationAgent.js';
import { prepareRecoveryPlan } from '../../agents/recoveryAgent.js';
import { normalizeLocale } from '../../services/i18n.js';

/**
 * POST /api/claims/:id/answers
 * Evaluates the claimant's free-text ownership answers and returns the verdict.
 * On VERIFIED, generates the Recovery Agent handover plan + pickup code + QR.
 *
 * Only the claimant themselves may submit answers: otherwise any caller could burn
 * another user's two attempts, or brute-force the hidden details on their behalf.
 */
export async function submitClaimAnswers(req, res, next) {
  try {
    const storage = getStorage();
    const claim = await storage.getClaimById(req.params.id);
    if (!claim) {
      return res.status(404).json({ error: 'Claim not found' });
    }
    if (claim.claimantId !== req.user.id && req.user.role !== 'admin') {
      return res.status(404).json({ error: 'Claim not found' });
    }

    const locale = normalizeLocale(req.get('accept-language'));
    const { claim: updatedClaim, evaluation } = await evaluateClaimSubmission({
      claim,
      answers: req.body.answers,
      storage,
      locale,
    });

    const match = await storage.getMatchById(updatedClaim.matchId);
    let recovery = null;

    if (match) {
      await notifyVerificationOutcome({ claim: updatedClaim, match, storage, locale });
      if (updatedClaim.verdict === 'VERIFIED') {
        recovery = await prepareRecoveryPlan({ match, storage });
      }
    }

    res.json({
      claim: sanitizeClaimForClient(updatedClaim),
      evaluation,
      recovery,
    });
  } catch (err) {
    next(err);
  }
}
