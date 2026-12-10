import { getStorage } from '../../services/storage/index.js';
import { subscribeItemStream } from '../../services/eventBus.js';

/**
 * GET /api/stream/:itemId
 * Server-Sent Events (SSE) endpoint streaming live Detective Agent Timeline events.
 * Replays persisted AgentLogs first so late subscribers see the complete journey.
 */
export async function streamItemTimeline(req, res) {
  const { itemId } = req.params;
  const storage = getStorage();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ itemId })}\n\n`);

  // Replay historical logs for this item
  const existingLogs = await storage.listAgentLogs(itemId);
  for (const log of existingLogs) {
    res.write(`event: agent_step\ndata: ${JSON.stringify(log)}\n\n`);
  }

  const unsubscribe = subscribeItemStream(itemId, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
      unsubscribe();
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
