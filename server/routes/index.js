import { Router } from 'express';
import { login, getCurrentUser } from '../controllers/authController.js';
import {
  createItem,
  listItems,
  listMyCases,
  smartSearchItems,
  getItemById,
  updateMyItem,
  getItemPosterQr,
  getItemMatches,
} from '../controllers/itemController.js';
import {
  getMatchById,
  claimMatch,
  listMatchMessages,
  postMatchMessage,
  streamMatchMessages,
} from '../controllers/matchController.js';
import { submitClaimAnswers } from '../controllers/claimController.js';
import {
  getRecovery,
  scheduleRecovery,
  confirmRecovery,
} from '../controllers/recoveryController.js';
import {
  listNotifications,
  markNotificationRead,
} from '../controllers/notificationController.js';
import { streamItemTimeline } from '../controllers/streamController.js';
import {
  getAdminStats,
  resolveFlaggedClaim,
  archiveItem,
  exportCasesCsv,
} from '../controllers/adminController.js';
import { runDemoFlow, runImposterDemoFlow } from '../controllers/demoController.js';
import { evaluate } from '../../scripts/evalMatching.mjs';
import {
  claimAnswerRateLimiter,
  pickupCodeRateLimiter,
  loginRateLimiter,
  demoRateLimiter,
  messageRateLimiter,
} from '../middleware/security.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/auth.js';
import { uploadSingleImage } from '../middleware/upload.js';
import {
  validateBody,
  loginSchema,
  createItemSchema,
  claimInitSchema,
  claimAnswersSchema,
  scheduleRecoverySchema,
  confirmRecoverySchema,
  resolveClaimSchema,
  archiveItemSchema,
  updateItemSchema,
  createMessageSchema,
} from '../middleware/validate.js';
import { isGeminiAvailable } from '../../services/gemini.js';
import { getStorage } from '../../services/storage/index.js';
import { CAMPUS_LOCATIONS, CAMPUS_ADJACENCY, ITEM_CATEGORIES } from '../config.js';

const router = Router();

// Health & metadata
router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'FindIt Detective',
    campus: 'NIAT SVYASA',
    storage: getStorage().backend,
    geminiConfigured: isGeminiAvailable(),
    timestamp: new Date().toISOString(),
  });
});

// Computed once at boot: the evaluation is deterministic and offline, so the number the
// UI shows is the number `node scripts/evalMatching.mjs` prints, not a figure typed into
// a template.
const MATCHING_EVAL = evaluate();

router.get('/meta', (_req, res) => {
  res.json({
    campus: 'NIAT SVYASA',
    locations: CAMPUS_LOCATIONS,
    adjacency: CAMPUS_ADJACENCY,
    categories: ITEM_CATEGORIES,
    matching: {
      pairs: MATCHING_EVAL.pairs,
      threshold: MATCHING_EVAL.threshold,
      precision: MATCHING_EVAL.precision,
      recall: MATCHING_EVAL.recall,
      f1: MATCHING_EVAL.f1,
    },
  });
});

// Auth
router.post('/auth/login', loginRateLimiter, validateBody(loginSchema), login);
router.get('/auth/me', requireAuth, getCurrentUser);

// Items -- the public board is readable by anyone; reporting requires a session so the
// report is attributable (reporterId is taken from the token, never from the body).
router.post('/items', requireAuth, uploadSingleImage, validateBody(createItemSchema), createItem);
router.get('/items/mine', requireAuth, listMyCases);
router.get('/items/smart-search', smartSearchItems);
router.get('/items', listItems);
router.get('/items/:id', getItemById);
router.patch('/items/:id', requireAuth, validateBody(updateItemSchema), updateMyItem);
router.get('/items/:id/poster-qr', getItemPosterQr);
router.get('/items/:id/matches', getItemMatches);

// Matches & Claims -- party-scoped: only the owner, finder, claimant or a campus admin.
router.get('/matches/:id', requireAuth, getMatchById);
router.post('/matches/:id/claim', requireAuth, validateBody(claimInitSchema), claimMatch);
router.get('/matches/:id/messages', requireAuth, listMatchMessages);
router.post(
  '/matches/:id/messages',
  requireAuth,
  messageRateLimiter,
  validateBody(createMessageSchema),
  postMatchMessage
);
router.get('/matches/:id/messages/stream', streamMatchMessages);
router.post(
  '/claims/:id/answers',
  requireAuth,
  claimAnswerRateLimiter,
  validateBody(claimAnswersSchema),
  submitClaimAnswers
);

// Recovery -- contacts, pickup code and QR are released only to the verified parties.
router.get('/recovery/:matchId', requireAuth, getRecovery);
router.post(
  '/recovery/:matchId/schedule',
  requireAuth,
  validateBody(scheduleRecoverySchema),
  scheduleRecovery
);
router.post(
  '/recovery/:matchId/confirm',
  requireAuth,
  pickupCodeRateLimiter,
  validateBody(confirmRecoverySchema),
  confirmRecovery
);

// Notifications -- always scoped to the authenticated user.
router.get('/notifications', requireAuth, listNotifications);
router.patch('/notifications/:id/read', requireAuth, markNotificationRead);

// Live SSE Agent Timeline (public agent trace; carries no hidden details or contacts)
router.get('/stream/:itemId', optionalAuth, streamItemTimeline);

// Admin Dashboard -- campus security only.
router.get('/admin/stats', requireAuth, requireRole('admin'), getAdminStats);
router.post(
  '/admin/claims/:id/resolve',
  requireAuth,
  requireRole('admin'),
  validateBody(resolveClaimSchema),
  resolveFlaggedClaim
);
router.post(
  '/admin/items/:id/archive',
  requireAuth,
  requireRole('admin'),
  validateBody(archiveItemSchema),
  archiveItem
);
router.get('/admin/export', requireAuth, requireRole('admin'), exportCasesCsv);

// Scripted Demo
router.post('/demo/run', requireAuth, demoRateLimiter, runDemoFlow);
router.post('/demo/imposter', requireAuth, demoRateLimiter, runImposterDemoFlow);

export default router;
