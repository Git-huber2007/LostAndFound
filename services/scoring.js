import { CAMPUS_ADJACENCY } from '../server/config.js';

export const SCORE_WEIGHTS = {
  attributes: 0.5,
  image: 0.2,
  location: 0.15,
  time: 0.15,
};

const HOUR_MS = 60 * 60 * 1000;
const FULL_SCORE_HOURS = 24;
const MAX_WINDOW_HOURS = 14 * 24; // 336 hours (14 days)

/**
 * Normalizes a string for token comparison.
 * @param {string} value
 * @returns {string}
 */
function norm(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts a Set of meaningful lowercase tokens from text or array of strings.
 * @param {string|string[]} input
 * @returns {Set<string>}
 */
export function tokenize(input) {
  const stopWords = new Set([
    'a', 'an', 'the', 'in', 'on', 'at', 'of', 'for', 'to', 'and', 'or', 'with',
    'my', 'near', 'from', 'by', 'is', 'it', 'was', 'left', 'lost', 'found',
  ]);
  const text = Array.isArray(input) ? input.join(' ') : String(input || '');
  return new Set(
    norm(text)
      .split(' ')
      .filter((t) => t.length > 1 && !stopWords.has(t))
  );
}

/**
 * Computes Jaccard similarity (0-100) between two token sets.
 * @param {Set<string>} setA
 * @param {Set<string>} setB
 * @returns {number}
 */
export function jaccardScore(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Math.round((intersection / union) * 100);
}

/**
 * Computes location proximity score (0-100) using the NIAT SVYASA campus adjacency map.
 * Same spot = 100, adjacent zone = 70, other campus zone = 25.
 * @param {string} locA
 * @param {string} locB
 * @returns {number}
 */
export function computeLocationScore(locA, locB) {
  const a = norm(locA);
  const b = norm(locB);
  if (!a || !b) return 25;
  if (a === b || a.includes(b) || b.includes(a)) return 100;

  for (const [zone, neighbors] of Object.entries(CAMPUS_ADJACENCY)) {
    const zNorm = norm(zone);
    if (zNorm === a || a.includes(zNorm)) {
      const isAdj = neighbors.some((n) => {
        const nNorm = norm(n);
        return nNorm === b || b.includes(nNorm);
      });
      if (isAdj) return 70;
    }
    if (zNorm === b || b.includes(zNorm)) {
      const isAdj = neighbors.some((n) => {
        const nNorm = norm(n);
        return nNorm === a || a.includes(nNorm);
      });
      if (isAdj) return 70;
    }
  }
  return 25;
}

/**
 * Computes time window score (0-100).
 * Found must be at or after lost; full score within 24h, linear decay to 0 at 14 days.
 * @param {string|Date} lostDateTime
 * @param {string|Date} foundDateTime
 * @returns {{ valid: boolean, score: number, hoursDiff: number }}
 */
export function computeTimeScore(lostDateTime, foundDateTime) {
  const lostMs = lostDateTime instanceof Date ? lostDateTime.getTime() : Date.parse(String(lostDateTime));
  const foundMs = foundDateTime instanceof Date ? foundDateTime.getTime() : Date.parse(String(foundDateTime));

  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) {
    return { valid: true, score: 50, hoursDiff: 0 };
  }

  const hoursDiff = (foundMs - lostMs) / HOUR_MS;
  if (hoursDiff < 0) {
    return { valid: false, score: 0, hoursDiff };
  }
  if (hoursDiff <= FULL_SCORE_HOURS) {
    return { valid: true, score: 100, hoursDiff };
  }
  if (hoursDiff >= MAX_WINDOW_HOURS) {
    return { valid: true, score: 0, hoursDiff };
  }

  const decayRatio = 1 - (hoursDiff - FULL_SCORE_HOURS) / (MAX_WINDOW_HOURS - FULL_SCORE_HOURS);
  return {
    valid: true,
    score: Math.max(0, Math.min(100, Math.round(decayRatio * 100))),
    hoursDiff,
  };
}

/**
 * Rule-based attribute similarity fallback (0-100) when Gemini is unavailable.
 * @param {import('./types.js').ItemRecord} lostItem
 * @param {import('./types.js').ItemRecord} foundItem
 * @returns {number}
 */
export function computeFallbackAttributeScore(lostItem, foundItem) {
  const fpA = lostItem.fingerprint || {};
  const fpB = foundItem.fingerprint || {};

  let points = 0;
  let maxPoints = 0;

  // Category (25 pts)
  maxPoints += 25;
  if (norm(lostItem.category) && norm(lostItem.category) === norm(foundItem.category)) {
    points += 25;
  }

  // Primary Color (20 pts)
  maxPoints += 20;
  const cA = norm(fpA.primaryColor);
  const cB = norm(fpB.primaryColor);
  if (cA && cB) {
    if (cA === cB || cA.includes(cB) || cB.includes(cA)) {
      points += 20;
    } else {
      const allColorsA = tokenize([cA, ...(fpA.secondaryColors || [])]);
      const allColorsB = tokenize([cB, ...(fpB.secondaryColors || [])]);
      points += Math.round((jaccardScore(allColorsA, allColorsB) / 100) * 14);
    }
  } else {
    points += 8;
  }

  // Brand (20 pts)
  maxPoints += 20;
  const bA = norm(fpA.brand);
  const bB = norm(fpB.brand);
  if (bA && bB && bA !== 'unknown' && bB !== 'unknown') {
    if (bA === bB || bA.includes(bB) || bB.includes(bA)) {
      points += 20;
    }
  } else {
    points += 8;
  }

  // Keywords, distinctive marks, visible text, title, description (35 pts)
  maxPoints += 35;
  const tokensA = tokenize([
    lostItem.title,
    lostItem.description,
    fpA.subcategory,
    fpA.material,
    fpA.visibleText,
    ...(fpA.distinctiveMarks || []),
    ...(fpA.keywords || []),
  ]);
  const tokensB = tokenize([
    foundItem.title,
    foundItem.description,
    fpB.subcategory,
    fpB.material,
    fpB.visibleText,
    ...(fpB.distinctiveMarks || []),
    ...(fpB.keywords || []),
  ]);

  // Asymmetric recall-friendly overlap so brief descriptions still score well against detailed ones
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const minSize = Math.max(1, Math.min(tokensA.size, tokensB.size));
  const overlapRatio = Math.min(1, overlap / minSize);
  points += Math.round(overlapRatio * 35);

  return Math.max(0, Math.min(100, Math.round((points / maxPoints) * 100)));
}

/**
 * Classifies a numeric score into a match tier.
 * @param {number} score
 * @returns {'Strong Match' | 'Possible Match' | 'Ignored'}
 */
/**
 * Score a candidate must reach to be shown at all, and the score at which it is called
 * a strong match. Both are measured, not guessed: `node scripts/evalMatching.mjs` sweeps
 * them over 31 labelled pairs. The original cutoff of 50 matched almost everything
 * (55% precision); at 80 precision is 84% with recall still 100%, and above 90 the
 * deterministic scorer made no false positives at all on that set.
 */
export const MIN_CANDIDATE_SCORE = 80;
export const STRONG_MATCH_SCORE = 90;

export function classifyMatchTier(score) {
  if (score >= STRONG_MATCH_SCORE) return 'Strong Match';
  if (score >= MIN_CANDIDATE_SCORE) return 'Possible Match';
  return 'Ignored';
}

/**
 * Computes the overall weighted match score and applies hard rules.
 * Hard rules:
 *  - Found before lost → rejected (score 0)
 *  - Different category → max score 20
 * When imageScore is null (one or both items lack an image), image weight (20%) is redistributed
 * proportionally across attributes, location, and time.
 *
 * @param {{
 *   lostItem: import('./types.js').ItemRecord,
 *   foundItem: import('./types.js').ItemRecord,
 *   attributeScore: number,
 *   imageScore?: number | null,
 *   hasBothImages?: boolean
 * }} params
 */
export function computeMatchScore({
  lostItem,
  foundItem,
  attributeScore,
  imageScore = null,
  hasBothImages = false,
}) {
  const timeResult = computeTimeScore(lostItem.dateTime, foundItem.dateTime);
  const locationScore = computeLocationScore(lostItem.location, foundItem.location);
  const attrScore = Math.max(0, Math.min(100, Math.round(attributeScore)));

  if (!timeResult.valid) {
    return {
      rejected: true,
      score: 0,
      tier: 'Ignored',
      breakdown: {
        attributes: attrScore,
        image: null,
        location: locationScore,
        time: 0,
      },
      reason: 'Found timestamp precedes lost timestamp.',
    };
  }

  let totalScore;
  const useImage = hasBothImages && typeof imageScore === 'number' && !Number.isNaN(imageScore);
  const imgScore = useImage ? Math.max(0, Math.min(100, Math.round(imageScore))) : null;

  if (useImage) {
    totalScore = Math.round(
      attrScore * SCORE_WEIGHTS.attributes +
        imgScore * SCORE_WEIGHTS.image +
        locationScore * SCORE_WEIGHTS.location +
        timeResult.score * SCORE_WEIGHTS.time
    );
  } else {
    const remainingWeight = SCORE_WEIGHTS.attributes + SCORE_WEIGHTS.location + SCORE_WEIGHTS.time;
    const wAttr = SCORE_WEIGHTS.attributes / remainingWeight;
    const wLoc = SCORE_WEIGHTS.location / remainingWeight;
    const wTime = SCORE_WEIGHTS.time / remainingWeight;
    totalScore = Math.round(
      attrScore * wAttr + locationScore * wLoc + timeResult.score * wTime
    );
  }

  // Hard rule: different category → max 20
  const catA = norm(lostItem.category);
  const catB = norm(foundItem.category);
  if (catA && catB && catA !== catB) {
    totalScore = Math.min(totalScore, 20);
  }

  totalScore = Math.max(0, Math.min(100, totalScore));

  return {
    rejected: false,
    score: totalScore,
    tier: classifyMatchTier(totalScore),
    // null, not 0: the photo signal was not used and its weight was redistributed.
    // Reporting 0 made the UI draw an empty bar, which reads as a failed comparison.
    breakdown: {
      attributes: attrScore,
      image: imgScore,
      location: locationScore,
      time: timeResult.score,
    },
  };
}
