import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../scripts/evalMatching.mjs';
import { MIN_CANDIDATE_SCORE, STRONG_MATCH_SCORE } from '../services/scoring.js';

describe('Matching Evaluation', () => {
  it('holds its measured operating point on the labelled set', () => {
    const r = evaluate();
    assert.ok(r.pairs >= 30, `expected at least 30 labelled pairs, got ${r.pairs}`);
    // Guards the regression this harness was written to catch: the original cutoff of 50
    // matched nearly every pair (55% precision).
    assert.ok(r.precision >= 80, `precision regressed to ${r.precision}%`);
    assert.ok(r.recall >= 95, `recall regressed to ${r.recall}%`);
  });

  it('never drops a real match in order to look precise', () => {
    const r = evaluate();
    assert.equal(r.falseNegatives, 0, `missed ${r.falseNegatives} genuine match(es)`);
  });

  it('keeps the strong-match band stricter than the candidate band', () => {
    assert.ok(STRONG_MATCH_SCORE > MIN_CANDIDATE_SCORE);
  });
});
