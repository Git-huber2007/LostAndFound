import { analyzeImageWithGemini } from '../services/gemini.js';
import { emitAgentStep } from '../services/eventBus.js';

/**
 * Vision Agent: analyzes uploaded item images via Gemini 2.5 Flash multimodal
 * and produces structured visual attributes plus accessible alt text.
 *
 * @param {{
 *   item: import('../services/types.js').ItemRecord,
 *   imageBuffer?: Buffer | null,
 *   mimeType?: string | null,
 *   storage: import('../services/types.js').StorageAdapter
 * }} params
 */
export async function runVisionAgent({ item, imageBuffer = null, mimeType = null, storage }) {
  const start = Date.now();
  await emitAgentStep({
    itemId: item.id,
    agent: 'Vision Agent',
    icon: '👁️',
    status: 'running',
    summary: imageBuffer
      ? 'Analyzing uploaded photo for color, brand, material, and distinctive marks...'
      : 'No raster photo uploaded; preparing visual baseline from item metadata...',
    storage,
  });

  try {
    const result = await analyzeImageWithGemini({
      imageBuffer,
      mimeType,
      hintText: `${item.title}. ${item.description}`,
      categoryHint: item.category,
      itemId: item.id,
    });

    const durationMs = Date.now() - start;
    const summary = `Detected ${result.primaryColor !== 'unknown' ? result.primaryColor + ' ' : ''}${result.brand !== 'unknown' ? result.brand + ' ' : ''}${result.subcategory || result.category} (${Math.round((result.confidence || 0.75) * 100)}% confidence, ${result.source}).`;

    await emitAgentStep({
      itemId: item.id,
      agent: 'Vision Agent',
      icon: '👁️',
      status: 'done',
      summary,
      details: {
        category: result.category,
        primaryColor: result.primaryColor,
        brand: result.brand,
        material: result.material,
        distinctiveMarks: result.distinctiveMarks,
        confidence: result.confidence,
        source: result.source,
      },
      durationMs,
      storage,
    });

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await emitAgentStep({
      itemId: item.id,
      agent: 'Vision Agent',
      icon: '👁️',
      status: 'failed',
      summary: `Vision analysis encountered an error: ${message}`,
      durationMs: Date.now() - start,
      storage,
    });
    return null;
  }
}
