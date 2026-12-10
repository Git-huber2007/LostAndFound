import { api, esc, formatDate, statusStamp, caseNo } from '../api.js';
import { icon } from '../icons.js';
import { createFocusTrap, setFieldError, clearFormErrors } from '../a11y.js';
import { showToast } from '../components/toast.js';

const OPEN_STATUSES = new Set([
  'REPORTED',
  'ANALYZING',
  'MATCHING',
  'POTENTIAL_MATCH',
  'NO_MATCH_YET',
]);

/**
 * Opens a clean print-styled Lost Poster sheet with the item's photo, public description,
 * campus zone, and a QR code linking directly to its detail page.
 * @param {object} item
 */
async function openPrintPoster(item) {
  try {
    const { url, qrDataUrl } = await api.getPosterQr(item.id);
    const win = window.open('', '_blank', 'width=820,height=980');
    if (!win) {
      showToast('Allow pop-ups to open the printable lost poster.');
      return;
    }

    const photoSrc = item.imageUrl || `/data/photos/${item.category}.jpg`;
    win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>LOST Poster — ${esc(item.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #0f172a;
      background: #ffffff;
    }
    .poster {
      max-width: 720px;
      margin: 0 auto;
      border: 4px solid #0f172a;
      border-radius: 16px;
      overflow: hidden;
    }
    .banner {
      background: #4f46e5;
      color: #ffffff;
      padding: 24px 28px;
      text-align: center;
    }
    .banner h1 {
      margin: 0;
      font-size: 42px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .banner p {
      margin: 6px 0 0;
      font-size: 16px;
      opacity: 0.92;
    }
    .content {
      padding: 28px;
    }
    .photo {
      width: 100%;
      max-height: 340px;
      object-fit: cover;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      display: block;
      margin-bottom: 20px;
    }
    .item-title {
      margin: 0 0 10px;
      font-size: 28px;
    }
    .meta {
      display: flex;
      gap: 20px;
      flex-wrap: wrap;
      font-size: 15px;
      font-weight: 600;
      color: #334155;
      margin-bottom: 14px;
    }
    .desc {
      font-size: 16px;
      line-height: 1.55;
      color: #1e293b;
      margin: 0 0 24px;
    }
    .qr-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      padding-top: 20px;
      border-top: 2px dashed #cbd5e1;
    }
    .qr-footer img {
      width: 140px;
      height: 140px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
    }
    .no-print {
      text-align: center;
      margin-top: 20px;
    }
    .no-print button {
      padding: 10px 22px;
      font-size: 15px;
      font-weight: 600;
      background: #4f46e5;
      color: #fff;
      border: none;
      border-radius: 999px;
      cursor: pointer;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <article class="poster">
    <header class="banner">
      <h1>LOST ITEM</h1>
      <p>NIAT SVYASA Campus · FindIt Detective Recovery Desk</p>
    </header>
    <div class="content">
      <img class="photo" src="${esc(photoSrc)}" alt="${esc(item.imageAlt || item.title)}" />
      <h2 class="item-title">${esc(item.title)}</h2>
      <div class="meta">
        <span>Zone: ${esc(item.location)}</span>
        <span>Category: ${esc(item.category.replace(/_/g, ' '))}</span>
        <span>Reported: ${esc(formatDate(item.dateTime))}</span>
      </div>
      <p class="desc">${esc(item.description)}</p>
      <div class="qr-footer">
        <div>
          <strong style="font-size:18px;display:block;margin-bottom:6px">Found this item?</strong>
          <p style="margin:0;color:#475569;font-size:14px">
            Scan the QR code to report it on FindIt Detective or hand it in at the NIAT SVYASA
            Security Desk (Main Gate). Ownership is verified privately before contact release.
          </p>
          <p style="margin:8px 0 0;font-family:monospace;font-size:12px;color:#64748b">${esc(url)}</p>
        </div>
        <img src="${esc(qrDataUrl)}" alt="QR code linking to item details" />
      </div>
    </div>
  </article>
  <div class="no-print">
    <button type="button" onclick="window.print()">Print Poster</button>
  </div>
</body>
</html>`);
    win.document.close();
  } catch (err) {
    showToast(err.message || 'Could not generate printable poster');
  }
}

/**
 * "My Cases" view (#my-cases): tracks the signed-in user's lost reports, found hand-ins,
 * active claims, and pickup codes in one place, with owner-only Edit/Withdraw and Print Lost Poster.
 *
 * @param {HTMLElement} container
 * @param {{ user: object | null, meta: object, onOpenAuth?: () => void }} ctx
 */
export async function renderMyCasesView(container, ctx) {
  if (!ctx.user) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">Sign in to view your cases</p>
        <p class="field-hint" style="margin-top:4px">
          Track your lost reports, found hand-ins, active claims, and pickup codes in one place.
        </p>
        <button type="button" id="btn-mycases-signin" class="btn btn-primary btn-sm" style="margin-top:16px">
          Sign in
        </button>
      </div>
    `;
    container.querySelector('#btn-mycases-signin')?.addEventListener('click', () => ctx.onOpenAuth?.());
    return;
  }

  container.innerHTML = '<div class="card"><div class="skeleton" style="height:240px"></div></div>';

  let data;
  try {
    data = await api.myItems();
  } catch (err) {
    container.innerHTML = `<div class="empty narrow">${esc(err.message)}</div>`;
    return;
  }

  const allMine = [...(data.lostItems || []), ...(data.foundItems || [])];
  const byId = new Map(allMine.map((i) => [i.id, i]));

  const renderItemRow = (item) => {
    const isOpen = OPEN_STATUSES.has(item.status);
    return `
      <article class="card stack-3">
        <div class="row-between">
          ${caseNo(item.id, item.type)}
          ${statusStamp(item.status)}
        </div>
        <div class="folder-body" style="padding:0">
          <img
            class="folder-photo"
            src="${esc(item.imageUrl || `/data/photos/${item.category}.jpg`)}"
            alt="${esc(item.imageAlt || item.title)}"
            width="120"
            height="80"
            loading="lazy"
            decoding="async"
          />
          <div style="flex:1;min-width:0">
            <h3 style="font-size:var(--t-md);margin:0">${esc(item.title)}</h3>
            <p class="text-muted" style="font-size:var(--t-sm);margin:6px 0">${esc(item.description)}</p>
            <div class="item-card-meta">
              <span>${icon('pin', { size: 13 })}${esc(item.location)}</span>
              <span>${icon('clock', { size: 13 })}${esc(formatDate(item.dateTime))}</span>
            </div>
          </div>
        </div>
        <div class="btn-row" style="padding-top:12px;border-top:1px solid var(--rule);flex-wrap:wrap">
          <a href="#timeline/${esc(item.id)}" class="btn btn-outline btn-sm">
            ${icon('activity', { size: 13 })} Case log
          </a>
          ${
            isOpen
              ? `
            <button type="button" class="btn btn-outline btn-sm" data-edit-item="${esc(item.id)}">
              Edit
            </button>
            <button type="button" class="btn btn-outline btn-sm" data-withdraw-item="${esc(item.id)}">
              Withdraw
            </button>
          `
              : ''
          }
          ${
            isOpen && item.type === 'LOST'
              ? `
            <button type="button" class="btn btn-primary btn-sm" data-print-poster="${esc(item.id)}">
              ${icon('qr', { size: 13 })} Print Lost Poster
            </button>
          `
              : ''
          }
        </div>
      </article>
    `;
  };

  container.innerHTML = `
    <section aria-labelledby="my-cases-heading" class="stack-5">
      <div class="page-head">
        <div>
          <span class="eyebrow">${icon('user')} ${esc(ctx.user.name)} · ${esc(ctx.user.role)}</span>
          <h1 id="my-cases-heading">My cases</h1>
          <p class="lede">
            Your lost reports, found hand-ins, active ownership claims, and Security Desk pickup codes.
          </p>
        </div>
        <div class="btn-row">
          <a href="#report/lost" class="btn btn-primary btn-sm">${icon('plus', { size: 13 })} Lost</a>
          <a href="#report/found" class="btn btn-outline btn-sm">${icon('plus', { size: 13 })} Found</a>
        </div>
      </div>

      ${
        (data.recoveries || []).length > 0
          ? `
        <div class="card stack-3">
          <div class="card-head">
            <h2>Active handovers &amp; pickup codes</h2>
            <span class="stamp stamp-found">${icon('qr')} ${data.recoveries.length}</span>
          </div>
          <div class="grid-2">
            ${data.recoveries
              .map(
                (r) => `
              <div class="delivery stack-2">
                <div class="row-between">
                  <strong>${esc(r.itemTitle)}</strong>
                  ${statusStamp(r.status)}
                </div>
                <div class="meta">${esc(r.location)}${r.selectedSlot ? ` · ${esc(r.selectedSlot)}` : ''}</div>
                ${
                  r.pickupCode
                    ? `<div class="case-no" style="font-size:1.15rem;letter-spacing:0.18em">Code: ${esc(r.pickupCode)}</div>`
                    : '<span class="meta">Owner presents pickup code at desk</span>'
                }
                <a href="#recovery/${esc(r.matchId)}" class="btn btn-outline btn-sm" style="width:max-content">
                  Open handover ${icon('arrowRight', { size: 13 })}
                </a>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      ${
        (data.claims || []).length > 0
          ? `
        <div class="card stack-3">
          <div class="card-head">
            <h2>Active claims</h2>
            <span class="meta">${data.claims.length} total</span>
          </div>
          <div class="stack-3">
            ${data.claims
              .map(
                (c) => `
              <div class="delivery row-between">
                <div>
                  <strong>${esc(c.itemTitle)}</strong>
                  <div class="meta">Verdict: ${esc(c.verdict)} · Attempts: ${c.attempts}/2</div>
                </div>
                <a href="#verify/${esc(c.matchId)}" class="btn btn-outline btn-sm">Open claim</a>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      <div class="stack-3">
        <div class="row-between">
          <h2>My lost reports (${(data.lostItems || []).length})</h2>
        </div>
        ${
          (data.lostItems || []).length === 0
            ? '<div class="empty"><p class="field-hint">You have not filed any lost reports yet.</p></div>'
            : `<div class="grid-2">${data.lostItems.map(renderItemRow).join('')}</div>`
        }
      </div>

      <div class="stack-3">
        <div class="row-between">
          <h2>My found hand-ins (${(data.foundItems || []).length})</h2>
        </div>
        ${
          (data.foundItems || []).length === 0
            ? '<div class="empty"><p class="field-hint">You have not reported any found items yet.</p></div>'
            : `<div class="grid-2">${data.foundItems.map(renderItemRow).join('')}</div>`
        }
      </div>
    </section>

    <div
      id="edit-item-modal"
      class="modal-backdrop hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-item-title"
    >
      <div class="modal-card stack-4">
        <div class="modal-header">
          <h2 id="edit-item-title">Edit open report</h2>
          <button type="button" class="icon-btn" id="edit-modal-close" aria-label="Close edit dialog">
            ${icon('x')}
          </button>
        </div>
        <form id="edit-item-form" class="stack-3" novalidate>
          <div class="field">
            <label for="edit-title">Title</label>
            <input id="edit-title" type="text" required minlength="3" maxlength="120" />
          </div>
          <div class="field">
            <label for="edit-location">Campus zone</label>
            <select id="edit-location" required>
              ${(ctx.meta?.locations || [])
                .map((loc) => `<option value="${esc(loc)}">${esc(loc)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="edit-desc">Description</label>
            <textarea id="edit-desc" rows="3" required minlength="10" maxlength="1200"></textarea>
          </div>
          <div class="btn-row" style="justify-content:flex-end">
            <button type="button" class="btn btn-outline btn-sm" id="edit-modal-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary btn-sm" id="edit-modal-save">Save changes</button>
          </div>
        </form>
      </div>
    </div>
  `;

  // Wire Edit Modal with universal focus trap + field error ARIA
  const editModal = container.querySelector('#edit-item-modal');
  const editForm = container.querySelector('#edit-item-form');
  const editTitle = container.querySelector('#edit-title');
  const editLoc = container.querySelector('#edit-location');
  const editDesc = container.querySelector('#edit-desc');
  let editingId = null;

  const editTrap = createFocusTrap(editModal, {
    manageLandmarks: false,
    onClose: () => {
      editingId = null;
    },
  });

  const closeEdit = () => {
    editTrap.deactivate();
    editingId = null;
  };

  container.querySelector('#edit-modal-close')?.addEventListener('click', closeEdit);
  container.querySelector('#edit-modal-cancel')?.addEventListener('click', closeEdit);
  editModal?.addEventListener('click', (e) => {
    if (e.target === editModal) closeEdit();
  });

  container.querySelectorAll('[data-edit-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = byId.get(btn.getAttribute('data-edit-item'));
      if (!item) return;
      editingId = item.id;
      clearFormErrors(editForm);
      editTitle.value = item.title;
      editLoc.value = item.location;
      editDesc.value = item.description;
      editTrap.activate(editTitle);
    });
  });

  editForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!editingId) return;
    clearFormErrors(editForm);
    if (editTitle.value.trim().length < 3) {
      setFieldError(editTitle, 'Title must be at least 3 characters.');
      editTitle.focus();
      return;
    }
    if (editDesc.value.trim().length < 10) {
      setFieldError(editDesc, 'Description must be at least 10 characters.');
      editDesc.focus();
      return;
    }
    const saveBtn = container.querySelector('#edit-modal-save');
    saveBtn.disabled = true;
    try {
      await api.updateItem(editingId, {
        title: editTitle.value.trim(),
        location: editLoc.value,
        description: editDesc.value.trim(),
      });
      closeEdit();
      showToast('Report updated');
      await renderMyCasesView(container, ctx);
    } catch (err) {
      setFieldError(editTitle, err.message);
      showToast(err.message);
      saveBtn.disabled = false;
    }
  });

  // Wire Withdraw buttons
  container.querySelectorAll('[data-withdraw-item]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-withdraw-item');
      btn.disabled = true;
      try {
        await api.updateItem(id, { withdraw: true });
        showToast('Report withdrawn from open matching');
        await renderMyCasesView(container, ctx);
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
      }
    });
  });

  // Wire Print Lost Poster buttons
  container.querySelectorAll('[data-print-poster]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = byId.get(btn.getAttribute('data-print-poster'));
      if (!item) return;
      await openPrintPoster(item);
    });
  });
}
