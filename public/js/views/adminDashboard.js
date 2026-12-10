import { api, esc, formatDate, caseNo } from '../api.js';
import { icon } from '../icons.js';
import { renderCampusMap } from '../components/campusMap.js';
import { createFocusTrap } from '../a11y.js';
import { showToast } from '../components/toast.js';
import { animateCountUp, staggerElements } from '../motion.js';

/**
 * A ranked list with thin bars.
 * @param {Array<{ label: string, count: number }>} rows
 * @param {number} [leadIndex]
 */
function ranked(rows, leadIndex = 0) {
  if (!rows.length) return '<p class="field-hint">No records yet</p>';
  const max = Math.max(1, ...rows.map((r) => r.count));
  return `
    <div class="ranked">
      ${rows
        .slice(0, 7)
        .map(
          (r, i) => `
        <div class="ranked-row ${i === leadIndex ? 'factor is-lead' : 'factor'}">
          <span class="ranked-name" title="${esc(r.label)}">${esc(r.label)}</span>
          <span class="ranked-num">${r.count}</span>
          <div class="factor-track" role="img" aria-label="${esc(r.label)}: ${r.count}">
            <div class="factor-fill" style="width:${Math.round((r.count / max) * 100)}%"></div>
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

const ACTION_META = {
  DISMISS_FLAG: {
    title: 'Dismiss fraud flag',
    description: 'Removes this claim from the flagged queue while keeping its record in history.',
    confirmLabel: 'Dismiss flag',
    placeholder: 'Optional note (e.g. Verified verbally at desk)',
  },
  ALLOW_RETRY: {
    title: 'Allow verification retry',
    description: 'Resets the claimant’s attempts to 0/2 and notifies them to try verification again.',
    confirmLabel: 'Allow retry',
    placeholder: 'Optional note (e.g. Claimant misread question 2)',
  },
  CONFIRM_FRAUD: {
    title: 'Confirm fraudulent claim',
    description: 'Permanently marks this claim as confirmed fraud and locks the match as REJECTED.',
    confirmLabel: 'Confirm fraud',
    placeholder: 'Optional reason for security desk log',
  },
  ARCHIVE_ITEM: {
    title: 'Archive campus item',
    description: 'Moves this item to ARCHIVED status and removes it from automatic campus matching.',
    confirmLabel: 'Archive item',
    placeholder: 'Optional reason (e.g. Duplicate report or unclaimed after 30 days)',
  },
};

/**
 * The security desk: campus-wide numbers, interactive hotspot map, flagged claim resolution,
 * item archiving, CSV export, and audit log. Reachable only with the admin role.
 *
 * @param {HTMLElement} container
 * @param {{ meta?: object }} [ctx]
 */
export async function renderAdminDashboardView(container, ctx = {}) {
  container.innerHTML = '<div class="card"><div class="skeleton" style="height:240px"></div></div>';

  let data;
  try {
    data = await api.adminStats();
  } catch (err) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">The security desk is restricted</p>
        <p class="field-hint" style="margin-top:4px">${esc(err.message)}</p>
        <a href="#home" class="btn btn-outline btn-sm" style="margin-top:16px">Back to the desk</a>
      </div>
    `;
    return;
  }

  const k = data.kpis;
  const ledger = [
    { label: 'Reported', value: k.totalReported, change: `${k.lostCount} lost · ${k.foundCount} handed in` },
    { label: 'Matched', value: k.matchedCount, change: 'pairs scored above threshold' },
    {
      label: 'Recovered',
      value: `${k.recoveredCount}`,
      change: `${k.recoveryRate}% of lost reports`,
      accent: true,
    },
    { label: 'Median time', value: `${k.avgTimeToRecoverHours}h`, change: 'report to handover' },
  ];

  const activeItems = (data.items || []).slice(0, 12);
  const auditLogs = data.auditLogs || [];

  container.innerHTML = `
    <section aria-labelledby="desk-heading">
      <div class="page-head">
        <div>
          <span class="eyebrow">${icon('shield')} NIAT SVYASA security desk</span>
          <h1 id="desk-heading">Campus recovery record</h1>
          <p class="lede">Where things go missing, how fast they come back, and which claims failed.</p>
        </div>
        <div class="btn-row">
          <button type="button" id="btn-admin-export" class="btn btn-primary btn-sm">
            ${icon('file', { size: 14 })} Export CSV
          </button>
        </div>
      </div>

      <div class="ledger" style="margin-bottom: 32px">
        ${ledger
          .map(
            (c) => `
          <div class="ledger-cell">
            <div class="ledger-label">${esc(c.label)}</div>
            <div class="ledger-value ${c.accent ? 'is-accent' : ''}">${esc(c.value)}</div>
            <div class="ledger-change">${esc(c.change)}</div>
          </div>`
          )
          .join('')}
      </div>

      <div class="card tagged" style="margin-bottom: 24px">
        <div class="card-head">
          <h2>Claims that failed verification</h2>
          <span class="stamp ${data.flaggedClaims.length ? 'stamp-lost' : 'stamp-found'}">
            ${icon(data.flaggedClaims.length ? 'flag' : 'check')}
            ${data.flaggedClaims.length} flagged
          </span>
        </div>
        ${
          data.flaggedClaims.length === 0
            ? '<p class="field-hint">Every claim so far matched the finder’s sealed notes</p>'
            : `
          <div class="table-wrap">
            <table class="data-table">
              <caption class="sr-only">Claims that failed ownership verification</caption>
              <thead>
                <tr>
                  <th scope="col">Claim</th>
                  <th scope="col">Match</th>
                  <th scope="col">Attempts</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Reasoning</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${data.flaggedClaims
                  .map(
                    (c) => `
                  <tr>
                    <td><code>${esc(c.id)}</code></td>
                    <td><a href="#match/${esc(c.matchId)}">${caseNo(c.matchId)}</a></td>
                    <td class="meta">${c.attempts} of 2</td>
                    <td>
                      <span class="stamp stamp-lost">${icon('ban')}${esc(
                        c.fraudConfirmed ? 'FRAUD CONFIRMED' : c.verdict
                      )}</span>
                    </td>
                    <td class="text-muted">${esc(c.reasoning)}</td>
                    <td>
                      <div class="btn-row" style="gap:6px;flex-wrap:wrap">
                        <button type="button" class="btn btn-outline btn-sm" data-resolve-claim="${esc(c.id)}" data-resolve-action="DISMISS_FLAG">
                          Dismiss
                        </button>
                        <button type="button" class="btn btn-outline btn-sm" data-resolve-claim="${esc(c.id)}" data-resolve-action="ALLOW_RETRY">
                          Allow retry
                        </button>
                        <button type="button" class="btn btn-outline btn-sm" data-resolve-claim="${esc(c.id)}" data-resolve-action="CONFIRM_FRAUD">
                          Confirm fraud
                        </button>
                      </div>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        }
      </div>

      <div id="admin-hotspot-map"></div>

      <div class="grid-2" style="margin-bottom: 24px">
        <div class="card">
          <div class="card-head"><h2>Where items go missing</h2>${icon('pin')}</div>
          ${ranked(data.hotspots.map((h) => ({ label: h.location, count: h.count })))}
        </div>
        <div class="card">
          <div class="card-head"><h2>What goes missing</h2>${icon('tag')}</div>
          ${ranked(data.categories.map((c) => ({ label: c.category.replace(/_/g, ' '), count: c.count })))}
        </div>
      </div>

      <div class="card" style="margin-bottom: 24px">
        <div class="card-head">
          <h2>Manage campus items</h2>
          <span class="meta">Archive stale or duplicate reports</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <caption class="sr-only">Campus items available for archiving</caption>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Item</th>
                <th scope="col">Location</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              ${activeItems
                .map(
                  (item) => `
                <tr>
                  <td>${caseNo(item.id, item.type)}</td>
                  <td>${esc(item.title)}</td>
                  <td class="meta">${esc(item.location)}</td>
                  <td><span class="stamp ${item.status === 'ARCHIVED' ? 'stamp-warn' : 'stamp-work'}">${esc(item.status)}</span></td>
                  <td>
                    ${
                      item.status === 'ARCHIVED'
                        ? '<span class="meta">Archived</span>'
                        : `<button type="button" class="btn btn-outline btn-sm" data-archive-item="${esc(item.id)}" data-archive-title="${esc(item.title)}">Archive</button>`
                    }
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <h2>Admin audit log</h2>
            <span class="meta">${auditLogs.length} recorded</span>
          </div>
          ${
            auditLogs.length === 0
              ? '<p class="field-hint">No admin actions logged yet</p>'
              : `<div class="stack-3">
                  ${auditLogs
                    .map(
                      (a) => `
                    <div class="delivery">
                      <div class="row-between" style="margin-bottom: 4px">
                        <span class="case-no">${esc(a.action)} · ${esc(a.targetId)}</span>
                        <span class="meta">${esc(formatDate(a.createdAt))}</span>
                      </div>
                      <div class="text-muted">${esc(a.note)}</div>
                      <div class="meta" style="margin-top:4px">by ${esc(a.adminEmail)}</div>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
          }
        </div>

        <div class="card">
          <div class="card-head">
            <h2>Outgoing messages</h2>
            <span class="meta">simulated email and SMS</span>
          </div>
          ${
            data.recentDeliveries.length === 0
              ? '<p class="field-hint">Nothing sent yet</p>'
              : `<div class="stack-3">
                  ${data.recentDeliveries
                    .map(
                      (d) => `
                    <div class="delivery">
                      <div class="row-between" style="margin-bottom: 4px">
                        <span class="case-no">${esc(d.channel)} → ${esc(d.to)}</span>
                        <span class="meta">${esc(formatDate(d.createdAt))}</span>
                      </div>
                      <span class="text-muted">${esc(d.message)}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
          }
        </div>
      </div>
    </section>

    <div
      id="admin-confirm-modal"
      class="modal-backdrop hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-title"
    >
      <div class="modal-card stack-4">
        <div class="modal-header">
          <div>
            <h2 id="admin-confirm-title">Confirm admin action</h2>
            <p id="admin-confirm-desc" class="field-hint" style="margin-top:4px"></p>
          </div>
          <button type="button" class="icon-btn" id="admin-confirm-close" aria-label="Cancel action">
            ${icon('x')}
          </button>
        </div>
        <div class="field">
          <label for="admin-confirm-note">Audit note (optional)</label>
          <textarea id="admin-confirm-note" rows="3" maxlength="400"></textarea>
        </div>
        <div class="btn-row" style="justify-content:flex-end">
          <button type="button" class="btn btn-outline btn-sm" id="admin-confirm-cancel">Cancel</button>
          <button type="button" class="btn btn-primary btn-sm" id="admin-confirm-submit">Confirm</button>
        </div>
      </div>
    </div>
  `;

  // Wire confirmation modal with universal WCAG 2.2 focus trap
  const modal = container.querySelector('#admin-confirm-modal');
  const modalTitle = container.querySelector('#admin-confirm-title');
  const modalDesc = container.querySelector('#admin-confirm-desc');
  const modalNote = container.querySelector('#admin-confirm-note');
  const modalSubmit = container.querySelector('#admin-confirm-submit');
  let pendingAction = null;

  const confirmTrap = createFocusTrap(modal, {
    manageLandmarks: false,
    onClose: () => {
      pendingAction = null;
    },
  });

  function closeConfirmModal() {
    confirmTrap.deactivate();
    pendingAction = null;
  }

  function openConfirmModal(actionKey, targetId, extraLabel, onConfirm) {
    const meta = ACTION_META[actionKey];
    if (!meta || !modal) return;
    pendingAction = onConfirm;
    modalTitle.textContent = `${meta.title}${extraLabel ? ` — ${extraLabel}` : ''}`;
    modalDesc.textContent = `${meta.description} (Target: ${targetId})`;
    modalNote.value = '';
    modalNote.placeholder = meta.placeholder;
    modalSubmit.textContent = meta.confirmLabel;
    modalSubmit.disabled = false;
    confirmTrap.activate(modalNote);
  }

  container.querySelector('#admin-confirm-close')?.addEventListener('click', closeConfirmModal);
  container.querySelector('#admin-confirm-cancel')?.addEventListener('click', closeConfirmModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeConfirmModal();
  });

  modalSubmit?.addEventListener('click', async () => {
    if (!pendingAction) return;
    modalSubmit.disabled = true;
    try {
      await pendingAction(modalNote.value.trim());
      closeConfirmModal();
      await renderAdminDashboardView(container, ctx);
    } catch (err) {
      showToast(err.message || 'Admin action failed');
      modalSubmit.disabled = false;
    }
  });

  // Wire flagged claim action buttons
  container.querySelectorAll('[data-resolve-claim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const claimId = btn.getAttribute('data-resolve-claim');
      const action = btn.getAttribute('data-resolve-action');
      openConfirmModal(action, claimId, '', async (note) => {
        await api.adminResolveClaim(claimId, action, note);
        showToast(`Claim ${claimId} updated (${action})`);
      });
    });
  });

  // Wire item archive buttons
  container.querySelectorAll('[data-archive-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const itemId = btn.getAttribute('data-archive-item');
      const title = btn.getAttribute('data-archive-title');
      openConfirmModal('ARCHIVE_ITEM', itemId, title, async (reason) => {
        await api.adminArchiveItem(itemId, reason);
        showToast(`Archived "${title}"`);
      });
    });
  });

  // Wire CSV export button
  const exportBtn = container.querySelector('#btn-admin-export');
  exportBtn?.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const csv = await api.adminExportCsv();
      const blob = new window.Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'findit-detective-cases.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Exported campus cases CSV');
      await renderAdminDashboardView(container, ctx);
    } catch (err) {
      showToast(err.message || 'CSV export failed');
      exportBtn.disabled = false;
    }
  });

  // Render interactive Campus Hotspot Distribution SVG map
  const hotspotMapMount = container.querySelector('#admin-hotspot-map');
  if (hotspotMapMount) {
    const hotspotCounts = {};
    for (const h of data.hotspots || []) {
      hotspotCounts[h.location] = { total: h.count };
    }
    renderCampusMap(hotspotMapMount, {
      mode: 'hotspot',
      counts: hotspotCounts,
      adjacency: ctx.meta?.adjacency,
      title: 'Campus hotspot distribution',
      subtitle:
        'Live density of lost & found reports across all 12 NIAT SVYASA zones and their adjacency paths.',
    });
  }

  staggerElements(container, '.ledger-cell');
  staggerElements(container, '.ranked-row .factor-fill');
  const valEls = container.querySelectorAll('.ledger-value');
  animateCountUp(valEls[0], k.totalReported);
  animateCountUp(valEls[1], k.matchedCount);
  animateCountUp(valEls[2], k.recoveredCount);
  animateCountUp(valEls[3], k.avgTimeToRecoverHours, { decimals: 1, suffix: 'h' });
}
