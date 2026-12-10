import { parseDescriptionWithGemini } from '../services/gemini.js';
import { emitAgentStep } from '../services/eventBus.js';

/**
 * Merges Vision Agent output and Description Agent output into a single item fingerprint.
 * @param {import('../services/types.js').ItemFingerprint | null} visionFp
 * @param {import('../services/types.js').ItemFingerprint | null} descFp
 * @param {string} [fallbackCategory]
 */
export function mergeFingerprints(visionFp, descFp, fallbackCategory = 'other') {
  /** @type {import('../services/types.js').ItemFingerprint} */
  const v = visionFp || {};
  /** @type {import('../services/types.js').ItemFingerprint} */
  const d = descFp || {};

  const pick = (a, b, fallback = 'unknown') => {
    if (a && a !== 'unknown' && a !== '') return a;
    if (b && b !== 'unknown' && b !== '') return b;
    return fallback;
  };

  const dedupe = (arrA = [], arrB = []) =>
    Array.from(new Set([...arrA, ...arrB].map((s) => String(s).trim()).filter(Boolean)));

  return {
    category: pick(d.category, v.category, fallbackCategory),
    subcategory: pick(v.subcategory, d.subcategory, fallbackCategory.replace('_', ' ')),
    primaryColor: pick(v.primaryColor, d.primaryColor, 'unknown'),
    secondaryColors: dedupe(v.secondaryColors, d.secondaryColors),
    brand: pick(d.brand, v.brand, 'unknown'),
    material: pick(v.material, d.material, 'unknown'),
    distinctiveMarks: dedupe(v.distinctiveMarks, d.distinctiveMarks),
    condition: pick(v.condition, d.condition, 'good'),
    visibleText: pick(v.visibleText, d.visibleText, ''),
    keywords: dedupe(d.keywords, v.keywords),
    confidence: Number(
      (((v.confidence || 0.75) + (d.confidence || 0.75)) / 2).toFixed(2)
    ),
  };
}

/**
 * Description Agent: parses user text description into structured attributes + keywords
 * and merges with Vision Agent output into one unified item fingerprint.
 *
 * @param {{
 *   item: import('../services/types.js').ItemRecord,
 *   visionOutput: import('../services/types.js').ItemFingerprint | null,
 *   storage: import('../services/types.js').StorageAdapter
 * }} params
 */
export async function runDescriptionAgent({ item, visionOutput, storage }) {
  const start = Date.now();
  await emitAgentStep({
    itemId: item.id,
    agent: 'Description Agent',
    icon: '📝',
    status: 'running',
    summary: 'Parsing description text into structured attributes and merging item fingerprint...',
    storage,
  });

  try {
    const descOutput = await parseDescriptionWithGemini({
      title: item.title,
      description: item.description,
      categoryHint: item.category,
      itemId: item.id,
    });

    const fingerprint = mergeFingerprints(visionOutput, descOutput, item.category);
    const imageAlt = visionOutput?.altText || item.imageAlt || item.title;

    await storage.updateItem(item.id, {
      fingerprint,
      imageAlt,
      category: item.category || fingerprint.category,
    });

    const durationMs = Date.now() - start;
    await emitAgentStep({
      itemId: item.id,
      agent: 'Description Agent',
      icon: '📝',
      status: 'done',
      summary: `Built unified fingerprint (${fingerprint.keywords.length} keywords, color: ${fingerprint.primaryColor}, brand: ${fingerprint.brand}).`,
      details: { fingerprint },
      durationMs,
      storage,
    });

    return fingerprint;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await emitAgentStep({
      itemId: item.id,
      agent: 'Description Agent',
      icon: '📝',
      status: 'failed',
      summary: `Description parsing failed: ${message}`,
      durationMs: Date.now() - start,
      storage,
    });
    return item.fingerprint || {};
  }
}
