import { config, ITEM_STATUS } from '../server/config.js';
import {
  generateVerificationQuestionsWithGemini,
  evaluateAnswersWithGemini,
} from '../services/gemini.js';
import { emitAgentStep } from '../services/eventBus.js';

/**
 * Strips server-only hiddenAnswers before returning a claim to any API caller.
 * @param {import('../services/types.js').ClaimRecord | null} claim
 */
export function sanitizeClaimForClient(claim) {
  if (!claim) return null;
  const { hiddenAnswers: _hidden, ...safe } = claim;
  return {
    ...safe,
    attemptsRemaining: Math.max(0, config.maxClaimAttempts - (claim.attempts || 0)),
  };
}

/**
 * Verification Agent (Step 1): initiates a claim on a match and generates 3 ownership
 * verification questions from the finder's HIDDEN details.
 *
 * @param {{ match: import('../services/types.js').MatchRecord, claimantId: string, storage: import('../services/types.js').StorageAdapter, locale?: string }} params
 */
export async function initiateClaimVerification({ match, claimantId, storage, locale = 'en' }) {
  const start = Date.now();
  const foundItem = await storage.getItemById(match.foundItemId);
  const lostItem = await storage.getItemById(match.lostItemId);
  if (!foundItem || !lostItem) {
    throw new Error('Associated lost or found item not found');
  }

  await emitAgentStep({
    itemId: lostItem.id,
    agent: 'Verification Agent',
    icon: '🛡️',
    status: 'running',
    summary: 'Generating 3 ownership verification questions from hidden finder details...',
    storage,
  });

  const existing = await storage.getClaimByMatchId(match.id);
  if (existing && existing.verdict !== 'REJECTED') {
    await emitAgentStep({
      itemId: lostItem.id,
      agent: 'Verification Agent',
      icon: '🛡️',
      status: 'done',
      summary: 'Loaded existing verification challenge for this match.',
      durationMs: Date.now() - start,
      storage,
    });
    return existing;
  }

  const generated = await generateVerificationQuestionsWithGemini(foundItem, locale);
  const claim = await storage.createClaim({
    matchId: match.id,
    claimantId,
    locale: generated.locale || locale,
    questions: generated.questions,
    hiddenAnswers: generated.hiddenAnswers,
    answers: [],
    verdict: 'PENDING',
    attempts: 0,
    flagged: false,
  });

  await storage.updateMatch(match.id, { status: ITEM_STATUS.CLAIMED });
  await storage.updateItem(lostItem.id, { status: ITEM_STATUS.CLAIMED });
  await storage.updateItem(foundItem.id, { status: ITEM_STATUS.CLAIMED });

  await emitAgentStep({
    itemId: lostItem.id,
    agent: 'Verification Agent',
    icon: '🛡️',
    status: 'done',
    summary: `Generated ${claim.questions.length} secret ownership questions (${generated.source}). Hidden answers locked server-side.`,
    details: { claimId: claim.id, questionCount: claim.questions.length },
    durationMs: Date.now() - start,
    storage,
  });

  return claim;
}

/**
 * Verification Agent (Step 2): evaluates claimant answers semantically against hidden answers.
 * Enforces max 2 attempts and flags REJECTED claims for Campus Admin fraud review.
 *
 * @param {{ claim: import('../services/types.js').ClaimRecord, answers: string[], storage: import('../services/types.js').StorageAdapter, locale?: string }} params
 */
export async function evaluateClaimSubmission({ claim, answers, storage, locale = 'en' }) {
  const start = Date.now();
  if (claim.attempts >= config.maxClaimAttempts) {
    /** @type {Error & { statusCode?: number }} */
    const err = new Error('Maximum verification attempts (2) reached for this claim.');
    err.statusCode = 409;
    throw err;
  }
  if (claim.verdict === 'VERIFIED') {
    return { claim, evaluation: { verdict: 'VERIFIED', score: claim.score, reasoning: claim.reasoning } };
  }

  const match = await storage.getMatchById(claim.matchId);
  const foundItem = match ? await storage.getItemById(match.foundItemId) : null;
  const lostItem = match ? await storage.getItemById(match.lostItemId) : null;

  if (lostItem) {
    await storage.updateItem(lostItem.id, { status: ITEM_STATUS.VERIFYING });
    await emitAgentStep({
      itemId: lostItem.id,
      agent: 'Verification Agent',
      icon: '🛡️',
      status: 'running',
      summary: `Evaluating ownership answers (Attempt ${claim.attempts + 1}/${config.maxClaimAttempts})...`,
      storage,
    });
  }

  const evaluation = await evaluateAnswersWithGemini({
    questions: claim.questions,
    hiddenAnswers: claim.hiddenAnswers,
    claimantAnswers: answers,
    hiddenDetails: foundItem?.hiddenDetails || '',
    locale: claim.locale || locale,
  });

  const nextAttempts = (claim.attempts || 0) + 1;
  let finalVerdict = evaluation.verdict;
  let flagged = false;

  if (finalVerdict === 'REJECTED' || (finalVerdict !== 'VERIFIED' && nextAttempts >= config.maxClaimAttempts)) {
    if (nextAttempts >= config.maxClaimAttempts && finalVerdict !== 'VERIFIED') {
      finalVerdict = 'REJECTED';
      flagged = true;
    } else if (finalVerdict === 'REJECTED') {
      flagged = true;
    }
  }

  const updatedClaim = await storage.updateClaim(claim.id, {
    answers,
    attempts: nextAttempts,
    verdict: finalVerdict,
    score: evaluation.score,
    reasoning: evaluation.reasoning,
    flagged,
  });

  if (match && lostItem && foundItem) {
    if (finalVerdict === 'VERIFIED') {
      await storage.updateMatch(match.id, { status: ITEM_STATUS.VERIFIED });
      await storage.updateItem(lostItem.id, { status: ITEM_STATUS.VERIFIED });
      await storage.updateItem(foundItem.id, { status: ITEM_STATUS.VERIFIED });
    } else if (finalVerdict === 'REJECTED' && nextAttempts >= config.maxClaimAttempts) {
      await storage.updateMatch(match.id, { status: ITEM_STATUS.REJECTED });
      await storage.updateItem(lostItem.id, { status: ITEM_STATUS.REJECTED });
    }

    await emitAgentStep({
      itemId: lostItem.id,
      agent: 'Verification Agent',
      icon: '🛡️',
      status: finalVerdict === 'REJECTED' ? 'failed' : 'done',
      summary: `Verdict: ${finalVerdict} (score: ${evaluation.score}%). ${evaluation.reasoning}`,
      details: { verdict: finalVerdict, score: evaluation.score, attempts: nextAttempts, flagged },
      durationMs: Date.now() - start,
      storage,
    });
  }

  return { claim: updatedClaim, evaluation: { ...evaluation, verdict: finalVerdict, flagged } };
}
