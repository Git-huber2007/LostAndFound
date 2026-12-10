import { ITEM_STATUS } from '../server/config.js';
import { emitAgentStep, broadcastSSE } from '../services/eventBus.js';
import { runVisionAgent } from './visionAgent.js';
import { runDescriptionAgent } from './descriptionAgent.js';
import { runMatchingAgent } from './matchingAgent.js';
import { notifyMatchesFound } from './notificationAgent.js';

/**
 * Orchestrator: automatically executes the multi-agent pipeline on every newly reported item.
 * Pipeline: Vision Agent → Description Agent (fingerprint merge) → Matching Agent (vs all open opposite items) → Notification Agent.
 *
 * @param {{
 *   item: import('../services/types.js').ItemRecord,
 *   imageBuffer?: Buffer | null,
 *   mimeType?: string | null,
 *   storage: import('../services/types.js').StorageAdapter
 * }} params
 */
export async function runReportOrchestrator({
  item,
  imageBuffer = null,
  mimeType = null,
  storage,
}) {
  const start = Date.now();
  try {
    await storage.updateItem(item.id, { status: ITEM_STATUS.ANALYZING });
    await emitAgentStep({
      itemId: item.id,
      agent: 'Orchestrator',
      icon: '🕵️',
      status: 'running',
      summary: `Detective pipeline started for ${item.type} report "${item.title}".`,
      storage,
    });

    // 1. Vision Agent
    const visionOutput = await runVisionAgent({ item, imageBuffer, mimeType, storage });

    // 2. Description Agent + Fingerprint Merge
    await runDescriptionAgent({ item, visionOutput, storage });

    // Refresh item with merged fingerprint before matching
    const enrichedItem = await storage.getItemById(item.id);

    // 3. Matching Agent (automatically compares & updates open opposite-type items)
    const matches = await runMatchingAgent({ item: enrichedItem, storage });

    // 4. Notification Agent
    await notifyMatchesFound({ item: enrichedItem, matches, storage });

    const finalItem = await storage.getItemById(item.id);
    await emitAgentStep({
      itemId: item.id,
      agent: 'Orchestrator',
      icon: '🕵️',
      status: 'done',
      summary: `Pipeline complete — item status is ${finalItem.status} (${matches.length} match candidate(s)).`,
      details: {
        status: finalItem.status,
        matches: matches.map((m) => ({ id: m.id, score: m.score, tier: m.tier })),
      },
      durationMs: Date.now() - start,
      storage,
    });

    broadcastSSE(item.id, 'pipeline_complete', {
      itemId: item.id,
      status: finalItem.status,
      matches,
    });

    return { item: finalItem, matches };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await emitAgentStep({
      itemId: item.id,
      agent: 'Orchestrator',
      icon: '🕵️',
      status: 'failed',
      summary: `Pipeline failed: ${message}`,
      durationMs: Date.now() - start,
      storage,
    });
    broadcastSSE(item.id, 'pipeline_error', { itemId: item.id, error: message });
    throw err;
  }
}
