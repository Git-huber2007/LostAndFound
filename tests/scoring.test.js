import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCORE_WEIGHTS,
  MIN_CANDIDATE_SCORE,
  STRONG_MATCH_SCORE,
  tokenize,
  jaccardScore,
  classifyMatchTier,
  computeLocationScore,
  computeTimeScore,
  computeFallbackAttributeScore,
  computeMatchScore,
} from '../services/scoring.js';

describe('Scoring Engine', () => {
  it('weights sum to 1.0 (100%)', () => {
    const sum =
      SCORE_WEIGHTS.attributes +
      SCORE_WEIGHTS.image +
      SCORE_WEIGHTS.location +
      SCORE_WEIGHTS.time;
    assert.equal(Number(sum.toFixed(4)), 1);
  });

  it('same location and near time with high attributes yields a Strong Match', () => {
    const res = computeMatchScore({
      lostItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T14:00:00.000Z',
      },
      foundItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T16:00:00.000Z',
      },
      attributeScore: 95,
      imageScore: 90,
      hasBothImages: true,
    });

    assert.equal(res.rejected, false);
    assert.ok(res.score >= STRONG_MATCH_SCORE, `Expected score >= 90, got ${res.score}`);
    assert.equal(res.tier, 'Strong Match');
    assert.equal(res.breakdown.location, 100);
    assert.equal(res.breakdown.time, 100);
    assert.equal(res.breakdown.image, 90);
  });

  it('boundary: score exactly at MIN_CANDIDATE_SCORE (80) and just below (79)', () => {
    assert.equal(MIN_CANDIDATE_SCORE, 80);
    assert.equal(classifyMatchTier(79), 'Ignored');
    assert.equal(classifyMatchTier(80), 'Possible Match');

    // Exact 80 with both images: 80*0.5 + 80*0.2 + 100*0.15 + 60*0.15 = 40 + 16 + 15 + 9 = 80
    // Or simpler: attr=60, img=100, loc=100, time=100 -> 30 + 20 + 15 + 15 = 80
    const at80 = computeMatchScore({
      lostItem: {
        category: 'wallets',
        location: 'Central Library',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'wallets',
        location: 'Central Library',
        dateTime: '2026-12-09T12:00:00.000Z',
      },
      attributeScore: 60,
      imageScore: 100,
      hasBothImages: true,
    });
    assert.equal(at80.score, 80);
    assert.equal(at80.tier, 'Possible Match');

    // Just below 80: attr=58, img=100, loc=100, time=100 -> 29 + 20 + 15 + 15 = 79
    const at79 = computeMatchScore({
      lostItem: {
        category: 'wallets',
        location: 'Central Library',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'wallets',
        location: 'Central Library',
        dateTime: '2026-12-09T12:00:00.000Z',
      },
      attributeScore: 58,
      imageScore: 100,
      hasBothImages: true,
    });
    assert.equal(at79.score, 79);
    assert.equal(at79.tier, 'Ignored');
  });

  it('boundary: score exactly at STRONG_MATCH_SCORE (90) and just below (89)', () => {
    assert.equal(STRONG_MATCH_SCORE, 90);
    assert.equal(classifyMatchTier(89), 'Possible Match');
    assert.equal(classifyMatchTier(90), 'Strong Match');

    // Exact 90: attr=80, img=100, loc=100, time=100 -> 40 + 20 + 15 + 15 = 90
    const at90 = computeMatchScore({
      lostItem: {
        category: 'phones',
        location: 'Innovation Lab',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'phones',
        location: 'Innovation Lab',
        dateTime: '2026-12-09T11:00:00.000Z',
      },
      attributeScore: 80,
      imageScore: 100,
      hasBothImages: true,
    });
    assert.equal(at90.score, 90);
    assert.equal(at90.tier, 'Strong Match');

    // Just below 90: attr=78, img=100, loc=100, time=100 -> 39 + 20 + 15 + 15 = 89
    const at89 = computeMatchScore({
      lostItem: {
        category: 'phones',
        location: 'Innovation Lab',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'phones',
        location: 'Innovation Lab',
        dateTime: '2026-12-09T11:00:00.000Z',
      },
      attributeScore: 78,
      imageScore: 100,
      hasBothImages: true,
    });
    assert.equal(at89.score, 89);
    assert.equal(at89.tier, 'Possible Match');
  });

  it('item with no photo sets breakdown.image to null and redistributes 20% image weight', () => {
    // Without image: remainingWeight = 0.8 -> wAttr=0.625, wLoc=0.1875, wTime=0.1875
    // attr=80, loc=100, time=100 -> 50 + 18.75 + 18.75 = 87.5 -> 88
    const noPhoto = computeMatchScore({
      lostItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T12:00:00.000Z',
      },
      attributeScore: 80,
      imageScore: null,
      hasBothImages: false,
    });

    assert.equal(noPhoto.rejected, false);
    assert.equal(noPhoto.breakdown.image, null);
    assert.equal(noPhoto.score, 88);
    assert.equal(noPhoto.tier, 'Possible Match');

    // Even if hasBothImages is true, NaN imageScore falls back to redistributed weights with image=null
    const nanImage = computeMatchScore({
      lostItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T12:00:00.000Z',
      },
      attributeScore: 80,
      imageScore: Number.NaN,
      hasBothImages: true,
    });
    assert.equal(nanImage.breakdown.image, null);
    assert.equal(nanImage.score, 88);
  });

  it('scores same, adjacent, reverse-adjacent, non-adjacent, and missing campus zones', () => {
    assert.equal(computeLocationScore('Central Library', 'Central Library'), 100);
    assert.equal(computeLocationScore('Central Library 2nd Floor', 'Central Library'), 100);
    assert.equal(computeLocationScore('Central Library', 'Innovation Lab'), 70);
    // Reverse adjacency check (second arg is key in CAMPUS_ADJACENCY)
    assert.equal(computeLocationScore('Innovation Lab', 'Central Library'), 70);
    // Non-adjacent campus zones
    assert.equal(computeLocationScore('Central Library', 'Sports Complex'), 25);
    assert.equal(computeLocationScore('Hostel Block A', 'Auditorium'), 25);
    // Empty / missing location
    assert.equal(computeLocationScore('', 'Central Library'), 25);
    assert.equal(computeLocationScore('Central Library', ''), 25);

    // Non-adjacent zones reduce overall match score even with strong attributes
    const distant = computeMatchScore({
      lostItem: {
        category: 'keys',
        location: 'Hostel Block A',
        dateTime: '2026-12-09T10:00:00.000Z',
      },
      foundItem: {
        category: 'keys',
        location: 'Auditorium',
        dateTime: '2026-12-09T11:00:00.000Z',
      },
      attributeScore: 80,
      imageScore: null,
      hasBothImages: false,
    });
    assert.equal(distant.breakdown.location, 25);
    assert.equal(distant.breakdown.image, null);
    // 80*0.625 + 25*0.1875 + 100*0.1875 = 50 + 4.6875 + 18.75 = 73.4375 -> 73 (Ignored)
    assert.equal(distant.score, 73);
    assert.equal(distant.tier, 'Ignored');
  });

  it('reports separated by weeks decay time score to 0 and lower match score', () => {
    // 3 weeks (21 days) apart
    const res = computeMatchScore({
      lostItem: {
        category: 'books',
        location: 'Central Library',
        dateTime: '2026-11-15T10:00:00.000Z',
      },
      foundItem: {
        category: 'books',
        location: 'Central Library',
        dateTime: '2026-12-06T10:00:00.000Z',
      },
      attributeScore: 85,
      imageScore: null,
      hasBothImages: false,
    });

    assert.equal(res.rejected, false);
    assert.equal(res.breakdown.time, 0);
    assert.equal(res.breakdown.image, null);
    // 85*0.625 + 100*0.1875 + 0*0.1875 = 53.125 + 18.75 = 71.875 -> 72 (Ignored)
    assert.equal(res.score, 72);
    assert.equal(res.tier, 'Ignored');
  });

  it('caps score at 20 when categories differ (hard rule)', () => {
    const res = computeMatchScore({
      lostItem: {
        category: 'earbuds',
        location: 'Central Library',
        dateTime: '2026-12-09T14:00:00.000Z',
      },
      foundItem: {
        category: 'wallets',
        location: 'Central Library',
        dateTime: '2026-12-09T15:00:00.000Z',
      },
      attributeScore: 100,
      imageScore: 100,
      hasBothImages: true,
    });

    assert.equal(res.rejected, false);
    assert.ok(res.score <= 20, `Expected capped score <= 20, got ${res.score}`);
    assert.equal(res.tier, 'Ignored');
  });

  it('rejects candidates found before they were lost (hard rule)', () => {
    const res = computeMatchScore({
      lostItem: {
        category: 'phones',
        location: 'Innovation Lab',
        dateTime: '2026-12-09T16:00:00.000Z',
      },
      foundItem: {
        category: 'phones',
        location: 'Innovation Lab',
        dateTime: '2026-12-09T14:00:00.000Z',
      },
      attributeScore: 98,
    });

    assert.equal(res.rejected, true);
    assert.equal(res.score, 0);
    assert.equal(res.tier, 'Ignored');
    assert.equal(res.breakdown.image, null);
    assert.equal(res.breakdown.time, 0);
  });

  it('time decay boundaries: invalid dates, negative, <=24h, mid decay, >=14d zero', () => {
    const base = Date.parse('2026-12-01T10:00:00.000Z');
    const hours = (h) => new Date(base + h * 3600000).toISOString();

    const invalidDate = computeTimeScore('not-a-date', hours(0));
    assert.equal(invalidDate.valid, true);
    assert.equal(invalidDate.score, 50);

    const before = computeTimeScore(hours(0), hours(-1));
    assert.equal(before.valid, false);
    assert.equal(before.score, 0);

    assert.equal(computeTimeScore(hours(0), hours(0)).score, 100);
    assert.equal(computeTimeScore(hours(0), hours(24)).score, 100);

    const mid = computeTimeScore(hours(0), hours(24 + 156)); // halfway between 24h and 336h
    assert.equal(mid.valid, true);
    assert.ok(mid.score >= 45 && mid.score <= 55, `Expected ~50, got ${mid.score}`);

    const at14d = computeTimeScore(hours(0), hours(14 * 24));
    assert.equal(at14d.valid, true);
    assert.equal(at14d.score, 0);

    const after14d = computeTimeScore(hours(0), hours(28 * 24)); // 4 weeks
    assert.equal(after14d.valid, true);
    assert.equal(after14d.score, 0);
  });

  it('tokenize, jaccardScore, and computeFallbackAttributeScore handle missing & partial attributes', () => {
    assert.equal(jaccardScore(new Set(), new Set()), 0);
    const toks = tokenize(['The', 'black', 'JBL', 'lost', 'near', 'library']);
    assert.equal(toks.has('jbl'), true);
    assert.equal(toks.has('the'), false);

    // Missing colors/brands/fingerprints still produce a bounded neutral score
    const minimal = computeFallbackAttributeScore(
      { category: 'bags', title: 'Backpack', description: 'Canvas bag' },
      { category: 'bags', title: 'Canvas Backpack', description: 'Found bag' }
    );
    assert.ok(minimal >= 50 && minimal <= 100, `Expected bounded score, got ${minimal}`);

    // Secondary color partial overlap + mismatched known brands
    const secondary = computeFallbackAttributeScore(
      {
        category: 'bottles',
        title: 'Bottle',
        description: 'Steel bottle',
        fingerprint: {
          primaryColor: 'navy',
          secondaryColors: ['silver', 'black'],
          brand: 'Milton',
          keywords: ['steel', 'bottle'],
        },
      },
      {
        category: 'bottles',
        title: 'Bottle',
        description: 'Steel bottle',
        fingerprint: {
          primaryColor: 'silver',
          secondaryColors: ['blue'],
          brand: 'Cello',
          keywords: ['steel', 'bottle'],
        },
      }
    );
    assert.ok(secondary > 40 && secondary < 90, `Expected mid score for partial color/brand mismatch, got ${secondary}`);
  });
});
