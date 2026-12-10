import { api, esc, formatDate, statusStamp, typeStamp, caseNo, scoreReadout } from '../api.js';
import { icon, agentIcon } from '../icons.js';
import { showToast } from './toast.js';

let activeEventSource = null;

/**
 * Closes any open SSE connection when leaving the case view.
 */
export function cleanupTimelineStream() {
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
}

/**
 * One case: the record, the agent log as it runs, the extracted fingerprint and the
 * leading match. The log is the moment here -- a chain-of-custody record, not a card stack.
 *
 * @param {HTMLElement} container
 * @param {{ itemId: string, onRefreshNotifs: () => Promise<void> }} ctx
 */
export async function renderTimelineView(container, ctx) {
  cleanupTimelineStream();

  container.innerHTML = `
    <section aria-labelledby="case-heading">
      <div class="page-head">
        <div>
          <span class="eyebrow">${icon('activity')} <span id="case-ref">Case record</span></span>
          <h1 id="case-heading">Case log</h1>
          <p class="lede" id="case-sub">Connecting to the agent stream</p>
        </div>
        <div class="btn-row">
          <a href="#browse" class="btn btn-outline btn-sm">${icon('arrowLeft', { size: 13 })} Board</a>
        </div>
      </div>

      <div id="case-record" class="card tagged" style="margin-bottom: 24px">
        <div class="skeleton" style="height:96px"></div>
      </div>

      <div id="case-outcome"></div>

      <div class="grid-2" style="align-items: start">
        <div class="card">
          <div class="card-head">
            <h2>Agent log</h2>
            <span class="meta" id="log-count">0 steps</span>
          </div>
          <div id="case-log" class="case-log" aria-live="polite" aria-atomic="false"></div>
        </div>

        <div class="stack-5">
          <div class="card" id="fingerprint-panel">
            <div class="card-head"><h2>Fingerprint</h2>${icon('fingerprint')}</div>
            <p class="field-hint">Waiting for the vision and description agents</p>
          </div>
          <div class="card" id="match-panel">
            <div class="card-head"><h2>Leading match</h2>${icon('target')}</div>
            <p class="field-hint">The matching agent is scoring every open report of the opposite kind</p>
          </div>
        </div>
      </div>
    </section>
  `;

  const logEl = container.querySelector('#case-log');
  const logCount = container.querySelector('#log-count');
  const recordEl = container.querySelector('#case-record');
  const fpPanel = container.querySelector('#fingerprint-panel');
  const matchPanel = container.querySelector('#match-panel');
  const outcomeEl = container.querySelector('#case-outcome');
  const subEl = container.querySelector('#case-sub');
  const refEl = container.querySelector('#case-ref');

  const seen = new Set();
  // An agent emits a `running` row and then its outcome. The outcome replaces the
  // running row rather than stacking under it, so the log reads as one line per step.
  const openRowByAgent = new Map();
  let steps = 0;

  async function loadRecord() {
    try {
      const { item } = await api.getItem(ctx.itemId);
      refEl.textContent = `${item.type === 'LOST' ? 'Lost report' : 'Handed in'} · ${item.location}`;
      subEl.textContent = item.title;

      recordEl.innerHTML = `
        <div class="card-head">
          ${caseNo(item.id, item.type)}
          <div class="btn-row">${typeStamp(item.type)}${statusStamp(item.status)}</div>
        </div>
        <div class="folder-body" style="padding: 0">
          <img
            class="folder-photo"
            src="${esc(item.imageUrl || `/data/images/${item.category}.svg`)}"
            alt="${esc(item.imageAlt || item.title)}"
            width="120"
            height="80"
            decoding="async"
          />
          <div style="flex:1;min-width:0">
            <h2 style="font-size:var(--t-md)">${esc(item.title)}</h2>
            <p class="text-muted" style="font-size:var(--t-sm);margin-top:8px;line-height:1.55">
              ${esc(item.description)}
            </p>
            <div class="item-card-meta" style="margin-top:12px">
              <span>${icon('pin', { size: 13 })}${esc(item.location)}</span>
              <span>${icon('clock', { size: 13 })}${esc(formatDate(item.dateTime))}</span>
              <span>${icon('tag', { size: 13 })}${esc(item.category.replace(/_/g, ' '))}</span>
            </div>
          </div>
        </div>
      `;

      if (item.fingerprint && Object.keys(item.fingerprint).length > 0) {
        renderFingerprint(item.fingerprint);
      }
    } catch (err) {
      recordEl.innerHTML = `<p class="text-muted">${esc(err.message)}</p>`;
    }
  }

  function renderFingerprint(fp) {
    const rows = [
      ['category', fp.category],
      ['colour', fp.primaryColor !== 'unknown' ? fp.primaryColor : null],
      ['brand', fp.brand !== 'unknown' ? fp.brand : null],
      ['material', fp.material !== 'unknown' ? fp.material : null],
      ['condition', fp.condition],
      ['marks', (fp.distinctiveMarks || []).join('; ')],
    ].filter(([, v]) => v);

    const keywords = (fp.keywords || []).slice(0, 8);

    fpPanel.innerHTML = `
      <div class="card-head"><h2>Fingerprint</h2>${icon('fingerprint')}</div>
      <dl class="folder-fields" style="gap: 8px 16px">
        ${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}
      </dl>
      ${
        keywords.length
          ? `<div class="chip-list" style="margin-top:16px">${keywords
              .map((k) => `<span class="chip">${esc(k)}</span>`)
              .join('')}</div>`
          : ''
      }
    `;
  }

  function renderTopMatch(m) {
    if (!m) {
      matchPanel.innerHTML = `
        <div class="card-head"><h2>Leading match</h2>${icon('target')}</div>
        <p class="field-hint">
          Nothing above 50% yet. The desk keeps scoring new reports and notifies you when one lands.
        </p>
      `;
      return;
    }

    const b = m.breakdown || {};
    matchPanel.innerHTML = `
      <div class="card-head"><h2>Leading match</h2>${caseNo(m.id)}</div>
      ${scoreReadout(m.score, m.tier)}
      <div class="item-card-meta" style="margin-top:16px">
        <span>attributes ${b.attributes ?? 0}%</span>
        <span>zone ${b.location ?? 0}%</span>
        <span>time ${b.time ?? 0}%</span>
      </div>
      <a href="#match/${esc(m.id)}" class="btn btn-primary btn-sm" style="margin-top:16px">
        Review and verify ${icon('arrowRight', { size: 13 })}
      </a>
    `;
  }

  function appendStep(log) {
    if (log.id && seen.has(log.id)) return;
    if (log.id) seen.add(log.id);

    const settled = log.status === 'done' || log.status === 'failed';
    const stateClass = settled ? (log.status === 'done' ? 'is-done' : 'is-failed') : 'is-running';
    const timing = settled
      ? log.durationMs
        ? `${(log.durationMs / 1000).toFixed(1)}s`
        : formatDate(log.createdAt)
      : 'running';

    const body = `
      <div class="log-head">
        <span class="log-agent">${agentIcon(log.agent)}${esc(log.agent.replace(/ Agent$/, ''))}</span>
        <span class="log-time">${esc(timing)}</span>
      </div>
      <p class="log-summary">${esc(log.summary)}</p>
    `;

    const open = openRowByAgent.get(log.agent);
    if (settled && open?.isConnected) {
      open.className = `log-row ${stateClass}`;
      open.innerHTML = body;
      openRowByAgent.delete(log.agent);
    } else {
      const row = document.createElement('div');
      row.className = `log-row ${stateClass}`;
      row.innerHTML = body;
      logEl.appendChild(row);
      steps += 1;
      if (!settled) openRowByAgent.set(log.agent, row);
    }

    logCount.textContent = `${steps} step${steps === 1 ? '' : 's'}`;

    if (log.details?.fingerprint) renderFingerprint(log.details.fingerprint);
    if (log.details?.topMatch) renderTopMatch(log.details.topMatch);
  }

  await loadRecord();

  api
    .getItemMatches(ctx.itemId)
    .then(({ matches }) => {
      if (matches?.length) renderTopMatch(matches[0]);
    })
    .catch(() => {});

  const es = new EventSource(`/api/stream/${encodeURIComponent(ctx.itemId)}`);
  activeEventSource = es;

  es.addEventListener('agent_step', (event) => {
    try {
      appendStep(JSON.parse(event.data));
    } catch {
      // a malformed frame is not worth tearing the stream down
    }
  });

  es.addEventListener('pipeline_complete', async (event) => {
    try {
      const payload = JSON.parse(event.data);
      await loadRecord();
      await ctx.onRefreshNotifs();
      if (payload.matches?.length) {
        renderTopMatch(payload.matches[0]);
        showToast(`${payload.matches[0].tier} at ${payload.matches[0].score}%`);
      }
    } catch {
      // ignore
    }
  });

  es.addEventListener('demo_complete', async (event) => {
    try {
      const payload = JSON.parse(event.data);
      await loadRecord();
      await ctx.onRefreshNotifs();
      outcomeEl.innerHTML =
        payload.mode === 'imposter' ? renderBlocked(payload) : renderRecovered(payload);
      cleanupTimelineStream();
    } catch {
      // ignore
    }
  });
}

/** The happy ending: the owner proved it and took the item home. */
function renderRecovered(payload) {
  return `
    <div class="notice notice-verified" style="margin-bottom: 24px">
      <div class="row-between">
        <div>
          <h2>Case closed — item returned to its owner</h2>
          <p class="text-muted" style="font-size:var(--t-sm);margin-top:4px">
            Matched at ${esc(String(payload.matchScore))}%, ownership
            ${esc(payload.evaluation?.verdict || '')}, handover confirmed at the security desk
          </p>
        </div>
        <div class="btn-row">
          <a href="#match/${esc(payload.matchId)}" class="btn btn-outline btn-sm">Match detail</a>
          <a href="#recovery/${esc(payload.matchId)}" class="btn btn-primary btn-sm">Handover record</a>
        </div>
      </div>
    </div>
  `;
}

/**
 * The adversarial ending. The whole argument of the product sits in two numbers put
 * next to each other: the match was right, and the claimant still was not the owner.
 */
function renderBlocked(payload) {
  const attempts = payload.attempts || [];
  return `
    <div class="notice notice-rejected" style="margin-bottom: 24px">
      <div class="row-between">
        <div>
          <h2>Claim refused — the item stays with the finder</h2>
          <p class="text-muted" style="font-size:var(--t-sm);margin-top:4px">
            Matched at ${esc(String(payload.matchScore))}% on the public details and still failed
            ownership twice. Campus Security has been notified.
          </p>
        </div>
        <div class="btn-row">
          <a href="#match/${esc(payload.matchId)}" class="btn btn-outline btn-sm">Match detail</a>
        </div>
      </div>
    </div>

    <section class="card" style="margin-bottom: 24px">
      <div class="card-head">
        <h2>What the claimant answered</h2>
        <span class="case-no">${esc(String(attempts.length))} of 2 attempts used</span>
      </div>
      ${attempts
        .map(
          (a, i) => `
        <div class="attempt ${i === 1 ? 'is-attack' : ''}">
          <div class="row-between">
            <div>
              <div class="attempt-no">Attempt ${i + 1} of 2</div>
              <div class="attempt-label">${esc(a.label || '')}</div>
            </div>
            <div class="btn-row">
              ${statusStamp(a.verdict)}
              <span class="case-no">${esc(String(a.score ?? 0))}%</span>
            </div>
          </div>
          <div class="attempt-quote">
            ${(a.answers || []).map((ans) => `<p>${esc(ans)}</p>`).join('')}
          </div>
          <p class="attempt-verdict">${esc(a.reasoning || '')}</p>
        </div>`
        )
        .join('')}
    </section>
  `;
}
