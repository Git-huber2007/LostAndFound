import { EventEmitter } from 'node:events';

/**
 * Internal event bus for inter-agent communication and live SSE streaming.
 */
export const agentEventBus = new EventEmitter();
agentEventBus.setMaxListeners(100);

/** @type {Map<string, Set<import('express').Response>>} */
const sseSubscribers = new Map();

/**
 * Subscribes an HTTP SSE response stream to updates for a given itemId.
 * @param {string} itemId
 * @param {import('express').Response} res
 * @returns {() => void} Unsubscribe cleanup function
 */
const MAX_SUBSCRIBERS_PER_ITEM = 50;

export function subscribeItemStream(itemId, res) {
  if (!sseSubscribers.has(itemId)) {
    sseSubscribers.set(itemId, new Set());
  }
  const set = sseSubscribers.get(itemId);
  if (set.size >= MAX_SUBSCRIBERS_PER_ITEM) {
    const oldest = set.values().next().value;
    if (oldest) {
      try {
        oldest.end();
      } catch {
        // ignore closed socket
      }
      set.delete(oldest);
    }
  }
  set.add(res);

  return () => {
    set.delete(res);
    if (set.size === 0) {
      sseSubscribers.delete(itemId);
    }
  };
}

/**
 * Sends a JSON-encoded Server-Sent Event to all subscribers of an itemId.
 * @param {string} itemId
 * @param {string} eventName
 * @param {object} payload
 */
export function broadcastSSE(itemId, eventName, payload) {
  const subs = sseSubscribers.get(itemId);
  if (!subs || subs.size === 0) return;

  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of subs) {
    try {
      res.write(data);
    } catch {
      subs.delete(res);
    }
  }
}

/**
 * Persists an AgentLog entry, emits it on the internal event bus, and streams it via SSE.
 * @param {{
 *   itemId: string,
 *   agent: string,
 *   icon?: string,
 *   status: 'running' | 'done' | 'failed',
 *   summary: string,
 *   details?: object | null,
 *   durationMs?: number,
 *   storage: import('./types.js').StorageAdapter
 * }} params
 */
export async function emitAgentStep({
  itemId,
  agent,
  icon = '🤖',
  status,
  summary,
  details = null,
  durationMs = 0,
  storage,
}) {
  const log = await storage.createAgentLog({
    itemId,
    agent,
    icon,
    status,
    summary,
    details,
    durationMs,
  });

  agentEventBus.emit('agent:step', log);
  broadcastSSE(itemId, 'agent_step', log);
  return log;
}
