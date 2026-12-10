import fs from 'node:fs/promises';
import path from 'node:path';
import { ITEM_STATUS, OPEN_MATCHABLE_STATUSES, ROOT_DIR } from '../server/config.js';
import { compareFingerprintsWithGemini, compareImagesWithGemini } from '../services/gemini.js';
import { computeMatchScore, MIN_CANDIDATE_SCORE } from '../services/scoring.js';
import { emitAgentStep } from '../services/eventBus.js';

/**
 * Loads a local raster image buffer for multimodal comparison if available.
 * @param {string | null} imageUrl
 * @returns {Promise<{ buffer: Buffer, mimeType: string } | null>}
 */
/** Server-owned directories a comparable photo may come from. */
const RASTER_ROOTS = ['/uploads/', '/data/photos/'];

async function loadLocalRasterImage(imageUrl) {
  if (!imageUrl || !RASTER_ROOTS.some((root) => imageUrl.startsWith(root))) return null;
  try {
    const ext = path.extname(imageUrl).toLowerCase();
    const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
    const mimeType = mimeMap[ext];
    if (!mimeType) return null;
    const fullPath = path.resolve(ROOT_DIR, imageUrl.replace(/^\/+/, ''));
    // the prefix check above is on the raw URL, so '..' could still climb out of ROOT_DIR
    if (!fullPath.startsWith(path.resolve(ROOT_DIR) + path.sep)) return null;
    const buffer = await fs.readFile(fullPath);
    return { buffer, mimeType };
  } catch {
    return null;
  }
}

/**
 * Matching Agent: compares a newly reported item against all OPEN items of the opposite type,
 * applies hard rules and weighted scoring, persists top 3 candidates (score >= MIN_CANDIDATE_SCORE),
 * and updates item lifecycle statuses.
 *
 * @param {{ item: import('../services/types.js').ItemRecord, storage: import('../services/types.js').StorageAdapter }} params
 */
export async function runMatchingAgent({ item, storage }) {
  const start = Date.now();
  const oppositeType = item.type === 'LOST' ? 'FOUND' : 'LOST';

  await storage.updateItem(item.id, { status: ITEM_STATUS.MATCHING });
  await emitAgentStep({
    itemId: item.id,
    agent: 'Matching Agent',
    icon: '🔍',
    status: 'running',
    summary: `Scanning open ${oppositeType} items across NIAT SVYASA campus for candidate matches...`,
    storage,
  });

  const allOpposite = await storage.listItems({ type: oppositeType });
  const candidates = allOpposite.filter((c) => OPEN_MATCHABLE_STATUSES.has(c.status));
  const itemImage = await loadLocalRasterImage(item.imageUrl);

  // Pre-filter impossible pairs BEFORE calling Gemini:
  // 1) different category is hard-capped at 20 (< MIN_CANDIDATE_SCORE)
  // 2) found before lost is always rejected
  const itemCategory = String(item.category || '').toLowerCase().trim();
  const eligible = candidates.filter((candidate) => {
    const candCategory = String(candidate.category || '').toLowerCase().trim();
    if (itemCategory && candCategory && itemCategory !== candCategory) return false;

    const lostItem = item.type === 'LOST' ? item : candidate;
    const foundItem = item.type === 'FOUND' ? item : candidate;
    const lostMs = Date.parse(lostItem.dateTime);
    const foundMs = Date.parse(foundItem.dateTime);
    if (!Number.isNaN(lostMs) && !Number.isNaN(foundMs) && foundMs < lostMs) return false;
    return true;
  });

  // Evaluate eligible candidates in parallel (bounded by eligible set)
  const evaluated = await Promise.all(
    eligible.map(async (candidate) => {
      const lostItem = item.type === 'LOST' ? item : candidate;
      const foundItem = item.type === 'FOUND' ? item : candidate;

      const attrResult = await compareFingerprintsWithGemini(lostItem, foundItem);

      let imageScore = null;
      let hasBothImages = false;
      // Skip expensive multimodal image comparison when attribute score is far too low to match
      if (itemImage && attrResult.attributeScore >= 35) {
        const candImage = await loadLocalRasterImage(candidate.imageUrl);
        if (candImage) {
          hasBothImages = true;
          const imgRes = await compareImagesWithGemini({
            lostImage: item.type === 'LOST' ? itemImage : candImage,
            foundImage: item.type === 'FOUND' ? itemImage : candImage,
            pairKey: `${lostItem.id}:${foundItem.id}`,
          });
          imageScore = imgRes.imageScore;
        }
      }

      const result = computeMatchScore({
        lostItem,
        foundItem,
        attributeScore: attrResult.attributeScore,
        imageScore,
        hasBothImages,
      });

      if (result.rejected || result.score < MIN_CANDIDATE_SCORE) return null;

      return {
        lostItem,
        foundItem,
        score: result.score,
        tier: result.tier,
        breakdown: result.breakdown,
        reasoning: attrResult.reasoning,
      };
    })
  );

  const scored = evaluated.filter(Boolean);

  scored.sort((a, b) => b.score - a.score);
  const topCandidates = scored.slice(0, 3);
  const savedMatches = [];

  for (const cand of topCandidates) {
    const existing = await storage.findMatchByPair(cand.lostItem.id, cand.foundItem.id);
    let match;
    if (existing) {
      match = await storage.updateMatch(existing.id, {
        score: cand.score,
        tier: cand.tier,
        breakdown: cand.breakdown,
        reasoning: cand.reasoning,
      });
    } else {
      match = await storage.createMatch({
        lostItemId: cand.lostItem.id,
        foundItemId: cand.foundItem.id,
        score: cand.score,
        tier: cand.tier,
        breakdown: cand.breakdown,
        reasoning: cand.reasoning,
        status: ITEM_STATUS.POTENTIAL_MATCH,
      });
    }
    savedMatches.push(match);

    // Promote opposite-type item from NO_MATCH_YET to POTENTIAL_MATCH automatically
    const opposite = item.type === 'LOST' ? cand.foundItem : cand.lostItem;
    if (opposite.status === ITEM_STATUS.NO_MATCH_YET || opposite.status === ITEM_STATUS.REPORTED) {
      await storage.updateItem(opposite.id, { status: ITEM_STATUS.POTENTIAL_MATCH });
    }
  }

  const newStatus = savedMatches.length > 0 ? ITEM_STATUS.POTENTIAL_MATCH : ITEM_STATUS.NO_MATCH_YET;
  await storage.updateItem(item.id, { status: newStatus });

  const durationMs = Date.now() - start;
  const top = savedMatches[0];
  const summary = top
    ? `Found ${savedMatches.length} candidate match(es). Top match: ${top.score}% (${top.tier}).`
    : `Checked ${candidates.length} open ${oppositeType} items — no match above 50% yet. Auto-watching future reports.`;

  await emitAgentStep({
    itemId: item.id,
    agent: 'Matching Agent',
    icon: '🔍',
    status: 'done',
    summary,
    details: {
      scannedCount: candidates.length,
      matchCount: savedMatches.length,
      topMatch: top ? { id: top.id, score: top.score, tier: top.tier, breakdown: top.breakdown } : null,
    },
    durationMs,
    storage,
  });

  return savedMatches;
}
