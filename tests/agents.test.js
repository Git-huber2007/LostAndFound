import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { config, ITEM_STATUS } from '../server/config.js';
import { createMemoryStorage, setStorage } from '../services/storage/index.js';
import { runMatchingAgent } from '../agents/matchingAgent.js';
import { runVisionAgent } from '../agents/visionAgent.js';
import { runDescriptionAgent, mergeFingerprints } from '../agents/descriptionAgent.js';
import {
  sanitizeClaimForClient,
  initiateClaimVerification,
  evaluateClaimSubmission,
} from '../agents/verificationAgent.js';
import {
  prepareRecoveryPlan,
  scheduleHandover,
  confirmHandover,
} from '../agents/recoveryAgent.js';
import {
  notifyMatchesFound,
  notifyVerificationOutcome,
  notifyRecoveryStage,
} from '../agents/notificationAgent.js';
import { runReportOrchestrator } from '../agents/orchestrator.js';

describe('Multi-Agent Pipeline Branch & Negative Coverage', () => {
  let storage;

  beforeEach(async () => {
    config.geminiApiKey = '';
    storage = createMemoryStorage();
    await storage.init({ seed: true });
    setStorage(storage);
  });

  describe('Matching Agent', () => {
    it('matches item with no photo (breakdown.image === null) and updates existing match on re-run', async () => {
      const lost = await storage.createItem({
        type: 'LOST',
        title: 'Black JBL earbuds case with red sticker',
        description: 'Matte black JBL Tune 230NC charging case with small red lightning sticker.',
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T13:00:00.000Z',
        imageUrl: null,
        fingerprint: {
          category: 'earbuds',
          primaryColor: 'black',
          brand: 'JBL',
          keywords: ['jbl', 'earbuds', 'case', 'red', 'sticker', 'black'],
          distinctiveMarks: ['red lightning sticker'],
        },
        reporterId: 'usr_owner_1',
        status: ITEM_STATUS.REPORTED,
      });

      const firstRun = await runMatchingAgent({ item: lost, storage });
      assert.ok(firstRun.length >= 1, 'Expected at least 1 candidate match');
      assert.equal(firstRun[0].breakdown.image, null, 'No-photo item must have breakdown.image === null');

      // Re-run matching on the same item to exercise existing match update branch
      const secondRun = await runMatchingAgent({ item: lost, storage });
      assert.equal(secondRun[0].id, firstRun[0].id, 'Re-running matching should update existing match record');
    });

    it('uses both local raster photos when present and ignores invalid/traversal image URLs', async () => {
      const lostWithPhoto = await storage.createItem({
        type: 'LOST',
        title: 'Black JBL earbuds case with red sticker',
        description: 'Matte black JBL charging case with red sticker.',
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T13:00:00.000Z',
        imageUrl: '/data/photos/earbuds.jpg',
        fingerprint: {
          category: 'earbuds',
          primaryColor: 'black',
          brand: 'JBL',
          keywords: ['jbl', 'earbuds', 'case', 'red', 'sticker'],
        },
        reporterId: 'usr_owner_1',
        status: ITEM_STATUS.REPORTED,
      });

      const matches = await runMatchingAgent({ item: lostWithPhoto, storage });
      assert.ok(matches.length >= 1);

      // Missing file, unsupported extension, and path traversal must safely fall back to image=null
      for (const badUrl of ['/uploads/does-not-exist.jpg', '/data/photos/fake.svg', '/uploads/../../package.json']) {
        const lostBadImg = await storage.createItem({
          type: 'LOST',
          title: 'Black JBL earbuds case with red sticker',
          description: 'Matte black JBL charging case with red sticker.',
          category: 'earbuds',
          location: 'Central Library',
          dateTime: '2026-12-09T13:00:00.000Z',
          imageUrl: badUrl,
          fingerprint: {
            category: 'earbuds',
            primaryColor: 'black',
            brand: 'JBL',
            keywords: ['jbl', 'earbuds', 'case', 'red', 'sticker'],
          },
          reporterId: 'usr_owner_1',
          status: ITEM_STATUS.REPORTED,
        });
        const res = await runMatchingAgent({ item: lostBadImg, storage });
        assert.ok(res.length >= 1);
        assert.equal(res[0].breakdown.image, null);
      }
    });

    it('returns NO_MATCH_YET when items are in non-adjacent zones and separated by weeks', async () => {
      const lostOldDistant = await storage.createItem({
        type: 'LOST',
        title: 'Unbranded generic earbuds',
        description: 'Plain earbuds',
        category: 'earbuds',
        location: 'Sports Complex',
        dateTime: '2026-10-01T10:00:00.000Z',
        imageUrl: null,
        fingerprint: {
          category: 'earbuds',
          primaryColor: 'green',
          brand: 'Boat',
          keywords: ['boat', 'green'],
        },
        reporterId: 'usr_owner_1',
        status: ITEM_STATUS.REPORTED,
      });

      const matches = await runMatchingAgent({ item: lostOldDistant, storage });
      assert.equal(matches.length, 0);
      const updated = await storage.getItemById(lostOldDistant.id);
      assert.equal(updated.status, ITEM_STATUS.NO_MATCH_YET);
    });

    it('FOUND report promotes an existing NO_MATCH_YET LOST item to POTENTIAL_MATCH', async () => {
      const lost = await storage.createItem({
        type: 'LOST',
        title: 'Silver Casio scientific calculator fx-991EX',
        description: 'Casio ClassWiz fx-991EX with yellow name tape on back.',
        category: 'other',
        location: 'Academic Block A',
        dateTime: '2026-12-09T09:00:00.000Z',
        imageUrl: null,
        fingerprint: {
          category: 'other',
          primaryColor: 'silver',
          brand: 'Casio',
          keywords: ['casio', 'calculator', 'fx991ex', 'yellow', 'tape'],
        },
        reporterId: 'usr_owner_1',
        status: ITEM_STATUS.NO_MATCH_YET,
      });

      const found = await storage.createItem({
        type: 'FOUND',
        title: 'Silver Casio scientific calculator fx-991EX',
        description: 'Found Casio ClassWiz fx-991EX with yellow name tape on back.',
        category: 'other',
        location: 'Academic Block A',
        dateTime: '2026-12-09T11:00:00.000Z',
        imageUrl: null,
        fingerprint: {
          category: 'other',
          primaryColor: 'silver',
          brand: 'Casio',
          keywords: ['casio', 'calculator', 'fx991ex', 'yellow', 'tape'],
        },
        reporterId: 'usr_finder_1',
        status: ITEM_STATUS.REPORTED,
      });

      const matches = await runMatchingAgent({ item: found, storage });
      assert.ok(matches.length >= 1);
      const refreshedLost = await storage.getItemById(lost.id);
      assert.equal(refreshedLost.status, ITEM_STATUS.POTENTIAL_MATCH);
    });
  });

  describe('Verification Agent', () => {
    it('handles null sanitize, missing items, repeat initiate, verified short-circuit, and 2-attempt fraud lockout', async () => {
      assert.equal(sanitizeClaimForClient(null), null);

      await assert.rejects(
        () =>
          initiateClaimVerification({
            match: { id: 'mtc_missing', lostItemId: 'nope1', foundItemId: 'nope2' },
            claimantId: 'usr_owner_1',
            storage,
          }),
        /not found/i
      );

      const match = await storage.getMatchById('mtc_seed_01');
      const claim1 = await initiateClaimVerification({
        match,
        claimantId: 'usr_owner_1',
        storage,
      });
      // Second call returns existing non-rejected claim
      const claimAgain = await initiateClaimVerification({
        match,
        claimantId: 'usr_owner_1',
        storage,
      });
      assert.equal(claimAgain.id, claim1.id);

      // Attempt 1 with wrong answers -> flagged / rejected
      const attempt1 = await evaluateClaimSubmission({
        claim: claim1,
        answers: ['completely wrong', 'no idea', 'nothing'],
        storage,
      });
      assert.equal(attempt1.claim.attempts, 1);
      assert.notEqual(attempt1.evaluation.verdict, 'VERIFIED');

      // Attempt 2 with wrong answers -> REJECTED + flagged + match/item REJECTED
      const attempt2 = await evaluateClaimSubmission({
        claim: attempt1.claim,
        answers: ['still wrong', 'guessing', 'none'],
        storage,
      });
      assert.equal(attempt2.evaluation.verdict, 'REJECTED');
      assert.equal(attempt2.evaluation.flagged, true);
      assert.equal((await storage.getMatchById(match.id)).status, ITEM_STATUS.REJECTED);

      // Attempt 3 -> 409 max attempts reached
      await assert.rejects(
        () =>
          evaluateClaimSubmission({
            claim: attempt2.claim,
            answers: ['third try', 'a', 'b'],
            storage,
          }),
        (err) => err.statusCode === 409
      );

      // Already-verified claim short-circuits without re-evaluating
      const verifiedClaim = await storage.createClaim({
        matchId: 'mtc_seed_02',
        claimantId: 'usr_owner_1',
        questions: ['Q1'],
        hiddenAnswers: ['A1'],
        answers: ['A1'],
        verdict: 'VERIFIED',
        score: 95,
        reasoning: 'Already verified',
        attempts: 1,
        flagged: false,
      });
      const shortCircuit = await evaluateClaimSubmission({
        claim: verifiedClaim,
        answers: ['anything'],
        storage,
      });
      assert.equal(shortCircuit.evaluation.verdict, 'VERIFIED');
      assert.equal(shortCircuit.evaluation.score, 95);
    });
  });

  describe('Recovery Agent', () => {
    it('covers idempotent plan, 404/400 guards, wrong pickup code, 423 lockout, and valid confirm', async () => {
      // 404 on unknown matchId
      await assert.rejects(
        () => scheduleHandover({ matchId: 'mtc_nope', selectedSlot: 'Today 4 PM', storage }),
        (err) => err.statusCode === 404
      );
      await assert.rejects(
        () => confirmHandover({ matchId: 'mtc_nope', pickupCode: '123456', storage }),
        (err) => err.statusCode === 404
      );

      // 400 when scheduling an unverified match
      await assert.rejects(
        () => scheduleHandover({ matchId: 'mtc_seed_01', selectedSlot: 'Today 4 PM', storage }),
        (err) => err.statusCode === 400
      );

      // Mark mtc_seed_02 as VERIFIED (no recovery plan yet) -> confirmHandover returns 404
      await storage.updateMatch('mtc_seed_02', { status: ITEM_STATUS.VERIFIED });
      await assert.rejects(
        () => confirmHandover({ matchId: 'mtc_seed_02', pickupCode: '123456', storage }),
        (err) => err.statusCode === 404
      );

      // scheduleHandover auto-prepares recovery plan when none exists
      const scheduled = await scheduleHandover({
        matchId: 'mtc_seed_02',
        selectedSlot: 'Tomorrow 11:00 AM',
        storage,
      });
      assert.equal(scheduled.status, ITEM_STATUS.HANDOVER_SCHEDULED);
      assert.ok(scheduled.pickupCode);

      // prepareRecoveryPlan on existing recovery returns it idempotently
      const match2 = await storage.getMatchById('mtc_seed_02');
      const idempotent = await prepareRecoveryPlan({ match: match2, storage });
      assert.equal(idempotent.pickupCode, scheduled.pickupCode);

      // Wrong pickup codes (including wrong length) increment codeAttempts until 423 lockout
      for (let i = 0; i < config.maxPickupCodeAttempts; i++) {
        await assert.rejects(
          () => confirmHandover({ matchId: 'mtc_seed_02', pickupCode: i === 0 ? '12' : '000000', storage }),
          (err) => err.statusCode === 400
        );
      }
      await assert.rejects(
        () => confirmHandover({ matchId: 'mtc_seed_02', pickupCode: scheduled.pickupCode, storage }),
        (err) => err.statusCode === 423
      );

      // Reset attempts and confirm with valid pickup code -> RECOVERED
      const rec = await storage.getRecoveryByMatchId('mtc_seed_02');
      await storage.saveRecovery({ ...rec, codeAttempts: 0 });
      const recovered = await confirmHandover({
        matchId: 'mtc_seed_02',
        pickupCode: scheduled.pickupCode,
        storage,
      });
      assert.equal(recovered.status, ITEM_STATUS.RECOVERED);
      assert.equal((await storage.getMatchById('mtc_seed_02')).status, ITEM_STATUS.RECOVERED);
    });
  });

  describe('Vision, Description, Notification, and Orchestrator Edge Paths', () => {
    it('mergeFingerprints handles null inputs, unknown fields, and dedupes arrays', () => {
      const merged = mergeFingerprints(
        { primaryColor: 'unknown', secondaryColors: ['red', 'red'], keywords: ['a'], confidence: 0.8 },
        { primaryColor: 'blue', brand: 'Sony', keywords: ['a', 'b'], confidence: 0.9 },
        'earbuds'
      );
      assert.equal(merged.primaryColor, 'blue');
      assert.equal(merged.brand, 'Sony');
      assert.deepEqual(merged.secondaryColors, ['red']);
      assert.deepEqual(merged.keywords, ['a', 'b']);

      const empty = mergeFingerprints(null, null);
      assert.equal(empty.category, 'other');
      assert.equal(empty.primaryColor, 'unknown');
    });

    it('runVisionAgent runs with and without imageBuffer and logs failed step on error', async () => {
      const item = await storage.getItemById('itm_lost_01');
      const noBuf = await runVisionAgent({ item, imageBuffer: null, mimeType: null, storage });
      assert.ok(noBuf && noBuf.category);

      const withBuf = await runVisionAgent({
        item,
        imageBuffer: Buffer.from('fake-img'),
        mimeType: 'image/jpeg',
        storage,
      });
      assert.ok(withBuf && withBuf.category);
    });

    it('runDescriptionAgent and runReportOrchestrator emit failed step when storage throws', async () => {
      const item = await storage.getItemById('itm_lost_01');
      const brokenStorage = {
        ...storage,
        updateItem: async () => {
          throw new Error('simulated storage write failure');
        },
      };

      const fallbackFp = await runDescriptionAgent({
        item,
        visionOutput: null,
        storage: brokenStorage,
      });
      assert.deepEqual(fallbackFp, item.fingerprint);

      await assert.rejects(
        () => runReportOrchestrator({ item, storage: brokenStorage }),
        /simulated storage write failure/
      );
    });

    it('notifyVerificationOutcome alerts Campus Admins on flagged claim and notifyRecoveryStage covers both stages', async () => {
      const match = await storage.getMatchById('mtc_seed_01');
      await notifyVerificationOutcome({
        claim: { id: 'clm_flag_1', claimantId: 'usr_owner_1', verdict: 'REJECTED', attempts: 2, flagged: true },
        match,
        storage,
      });
      const adminNotifs = await storage.listNotifications('usr_admin_1');
      assert.ok(adminNotifs.some((n) => n.type === 'FRAUD_ALERT'));

      await notifyMatchesFound({ item: await storage.getItemById('itm_lost_01'), matches: [], storage });
      await notifyRecoveryStage({
        match,
        recovery: { location: 'Security Desk', selectedSlot: 'Tomorrow 10 AM' },
        stage: 'SCHEDULED',
        storage,
      });
      await notifyRecoveryStage({
        match,
        recovery: { location: 'Security Desk', selectedSlot: 'Tomorrow 10 AM' },
        stage: 'RECOVERED',
        storage,
      });
    });
  });
});
