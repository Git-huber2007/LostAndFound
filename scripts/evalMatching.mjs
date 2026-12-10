/**
 * Offline evaluation of the matching pipeline.
 *
 * Runs the DETERMINISTIC path only - the same fingerprint extractor and scorer the
 * agents fall back to when Gemini is unavailable - so the numbers are reproducible
 * on any machine with no API key and no network. The live Gemini path scores the
 * attribute comparison at least as well, so treat these as the floor, not the ceiling.
 *
 * Run: node scripts/evalMatching.mjs [--json]
 */
import { MATCH_PAIRS } from '../tests/fixtures/matchPairs.js';
import { fallbackExtractAttributes } from '../services/gemini.js';
import {
  computeFallbackAttributeScore,
  computeMatchScore,
  MIN_CANDIDATE_SCORE,
} from '../services/scoring.js';

/** Fingerprints an item exactly as the Description Agent's fallback would. */
function fingerprint(item) {
  return {
    ...item,
    fingerprint: fallbackExtractAttributes(`${item.title} ${item.description}`, item.category),
  };
}

export function evaluate(pairs = MATCH_PAIRS, threshold = MIN_CANDIDATE_SCORE) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const errors = [];

  for (const { sameItem, note, lost, found } of pairs) {
    const lostItem = fingerprint(lost);
    const foundItem = fingerprint(found);
    const { score } = computeMatchScore({
      lostItem,
      foundItem,
      attributeScore: computeFallbackAttributeScore(lostItem, foundItem),
      imageScore: null,
      hasBothImages: false,
    });
    const predicted = score >= threshold;

    if (predicted && sameItem) tp += 1;
    else if (predicted && !sameItem) {
      fp += 1;
      errors.push({ kind: 'false positive', score, note });
    } else if (!predicted && sameItem) {
      fn += 1;
      errors.push({ kind: 'false negative', score, note });
    } else tn += 1;
  }

  const safeDiv = (a, b) => (b === 0 ? 0 : a / b);
  const precision = safeDiv(tp, tp + fp);
  const recall = safeDiv(tp, tp + fn);
  const f1 = safeDiv(2 * precision * recall, precision + recall);

  return {
    pairs: pairs.length,
    threshold,
    truePositives: tp,
    falsePositives: fp,
    trueNegatives: tn,
    falseNegatives: fn,
    precision: Math.round(precision * 1000) / 10,
    recall: Math.round(recall * 1000) / 10,
    f1: Math.round(f1 * 1000) / 10,
    accuracy: Math.round(safeDiv(tp + tn, pairs.length) * 1000) / 10,
    errors,
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('evalMatching.mjs')) {
  const result = evaluate();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`\nMatching evaluation - ${result.pairs} labelled pairs, threshold ${result.threshold}%\n`);
    console.log(`  precision  ${result.precision}%   (of the pairs it matched, how many were right)`);
    console.log(`  recall     ${result.recall}%   (of the real matches, how many it found)`);
    console.log(`  F1         ${result.f1}%`);
    console.log(`  accuracy   ${result.accuracy}%`);
    console.log(`\n  TP ${result.truePositives}  FP ${result.falsePositives}  TN ${result.trueNegatives}  FN ${result.falseNegatives}`);
    if (result.errors.length) {
      console.log('\n  Where it goes wrong:');
      for (const e of result.errors) console.log(`    ${e.kind} (${e.score}%) - ${e.note}`);
    }
    console.log('');
  }
}
