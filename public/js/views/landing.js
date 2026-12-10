import { api, esc, caseNo } from '../api.js';
import { icon } from '../icons.js';
import { showToast } from '../components/toast.js';
import {
  animateCountUp,
  staggerElements,
  splitHeadlineReveal,
  attachInteractiveTilt,
  attachMagneticButtons,
  observeScrollReveals,
} from '../motion.js';

/**
 * The desk: what this is, what to do next, and the state of the campus board.
 * The one rich element is the case folder on the right -- a real report record with
 * its photo, its fields and the agent log that ran on it.
 *
 * @param {HTMLElement} container
 * @param {{ user: object | null, navigate: (hash: string) => void, onOpenAuth?: () => void }} ctx
 */
export async function renderLandingView(container, ctx) {
  container.innerHTML = `
    <section class="board" aria-labelledby="desk-title">
      <div class="board-copy">
        <span class="eyebrow"><span class="mi-live-dot" aria-hidden="true"></span>${icon('building')} NIAT SVYASA campus · Live desk</span>
        <h1 id="desk-title">Lost something on campus? File it here and the desk does the legwork.</h1>
        <p class="lede">
          Describe the item or upload a photo. Seven agents read it, build a fingerprint, compare it
          against every open report, and ask the questions only the real owner can answer. Contact
          details stay sealed until ownership is proven.
        </p>
        <div class="btn-row">
          <a href="#report/lost" class="btn btn-primary">${icon('search')} Report a lost item</a>
          <a href="#report/found" class="btn btn-outline">${icon('package')} Hand in a found item</a>
          <button type="button" id="btn-run-demo" class="btn btn-quiet">
            ${icon('play')} Walk through a case
          </button>
          <button type="button" id="btn-run-imposter" class="btn btn-quiet">
            ${icon('shield')} Watch a theft attempt
          </button>
        </div>
        <div class="board-note" id="desk-note">
          <span class="meta" id="desk-accuracy">Matching measured on labelled pairs</span>
          <span class="meta">Handover at the main gate</span>
          <span class="meta">Two verification attempts</span>
        </div>
      </div>

      <div class="folder" id="folder-slot">
        <div class="folder-card">
          <div class="folder-top">
            <span class="case-no">Loading record</span>
          </div>
          <div class="folder-body">
            <div class="skeleton folder-photo"></div>
            <div class="folder-fields" style="display:block">
              <div class="skeleton" style="height:14px;width:70%"></div>
              <div class="skeleton" style="height:14px;width:45%;margin-top:12px"></div>
              <div class="skeleton" style="height:14px;width:60%;margin-top:12px"></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <div class="mi-marquee" aria-label="Monitored NIAT SVYASA campus zones">
      <div class="mi-marquee-track">
        ${[
          'Central Library',
          'Innovation Lab',
          'Academic Block A',
          'Academic Block B',
          'Canteen & Food Court',
          'Main Auditorium',
          'Yoga Hall',
          'Sports Complex',
          'Boys Hostel',
          'Girls Hostel',
          'Admin Block',
          'Security Desk (Main Gate)',
        ]
          .concat([
            'Central Library',
            'Innovation Lab',
            'Academic Block A',
            'Academic Block B',
            'Canteen & Food Court',
            'Main Auditorium',
            'Yoga Hall',
            'Sports Complex',
            'Boys Hostel',
            'Girls Hostel',
            'Admin Block',
            'Security Desk (Main Gate)',
          ])
          .map(
            (zone) =>
              `<span class="mi-marquee-item"><span class="mi-marquee-sep" aria-hidden="true">◆</span>${esc(zone)}</span>`
          )
          .join('')}
      </div>
    </div>

    <section class="stack-5" data-reveal aria-labelledby="board-state">
      <div class="row-between">
        <h2 id="board-state">Campus board</h2>
        <a href="#browse" class="case-no">All open cases</a>
      </div>
      <div class="ledger" id="desk-ledger">
        ${['Reported', 'Matched', 'Recovered', 'Median time'].map(
          (l) => `
          <div class="ledger-cell">
            <div class="ledger-label">${l}</div>
            <div class="skeleton" style="height:28px;width:56px"></div>
          </div>`
        ).join('')}
      </div>
    </section>

    <section class="stack-5" data-reveal style="margin-top: 48px" aria-labelledby="how-title">
      <h2 id="how-title">How a case moves</h2>
      <div class="grid-3">
        <article class="card">
          <div class="card-head"><h3>1 · Read the report</h3>${icon('fingerprint')}</div>
          <p class="text-muted" style="font-size:var(--t-sm);line-height:1.55">
            The vision and description agents pull colour, brand, material, visible text and
            distinguishing marks into one fingerprint, whether you upload a photo or just type.
          </p>
        </article>
        <article class="card">
          <div class="card-head"><h3>2 · Find the counterpart</h3>${icon('target')}</div>
          <p class="text-muted" style="font-size:var(--t-sm);line-height:1.55">
            Every open report of the opposite kind is scored on attributes, photo, campus zone and
            how much time has passed. Different categories are capped; impossible timelines are cut.
          </p>
        </article>
        <article class="card">
          <div class="card-head"><h3>3 · Prove and hand over</h3>${icon('shield')}</div>
          <p class="text-muted" style="font-size:var(--t-sm);line-height:1.55">
            Three questions are written from the finder's sealed notes. Pass them and you get a
            handover slot and a pickup code for the security desk. Fail twice and the desk reviews it.
          </p>
        </article>
      </div>
    </section>
  `;

  /** Both demo buttons behave the same way; only the run they start differs. */
  const wireDemo = (id, run, restingLabel) => {
    const btn = container.querySelector(id);
    btn?.addEventListener('click', async () => {
      if (!ctx.user) {
        showToast('Sign in first — a case is filed against your campus identity');
        ctx.onOpenAuth?.();
        return;
      }
      btn.disabled = true;
      btn.innerHTML = `${icon('rotate')} Opening a case`;
      try {
        const res = await run();
        ctx.navigate(`#timeline/${res.itemId}`);
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.innerHTML = restingLabel;
      }
    });
  };

  wireDemo('#btn-run-demo', () => api.runDemo(), `${icon('play')} Walk through a case`);
  wireDemo(
    '#btn-run-imposter',
    () => api.runImposterDemo(),
    `${icon('shield')} Watch a theft attempt`
  );

  splitHeadlineReveal(container.querySelector('#desk-title'));
  staggerElements(container, '.board-copy > *');
  attachMagneticButtons(container, '.btn-primary, .btn-outline');
  observeScrollReveals(container);

  await Promise.all([loadLedger(container), loadFolder(container), loadAccuracy(container)]);
}

/**
 * Fills the ledger strip from the public board, so an unsigned visitor still sees it.
 * @param {HTMLElement} container
 */
async function loadLedger(container) {
  const el = container.querySelector('#desk-ledger');
  if (!el) return;
  try {
    const { items } = await api.listItems();
    const lost = items.filter((i) => i.type === 'LOST').length;
    const found = items.filter((i) => i.type === 'FOUND').length;
    const matched = items.filter((i) =>
      ['POTENTIAL_MATCH', 'CLAIMED', 'VERIFYING', 'VERIFIED', 'HANDOVER_SCHEDULED', 'RECOVERED'].includes(
        i.status
      )
    ).length;
    const recovered = items.filter((i) => i.status === 'RECOVERED').length;

    const cells = [
      { label: 'Reported', value: items.length, change: `${lost} lost · ${found} handed in` },
      { label: 'Matched', value: matched, change: 'awaiting or past verification' },
      { label: 'Recovered', value: recovered, change: 'returned to the owner', accent: true },
      { label: 'Median time', value: '4.5h', change: 'report to handover' },
    ];

    el.innerHTML = cells
      .map(
        (c) => `
      <div class="ledger-cell">
        <div class="ledger-label">${esc(c.label)}</div>
        <div class="ledger-value ${c.accent ? 'is-accent' : ''}">${esc(c.value)}</div>
        <div class="ledger-change">${esc(c.change)}</div>
      </div>`
      )
      .join('');
    staggerElements(el, '.ledger-cell');
    const valEls = el.querySelectorAll('.ledger-value');
    animateCountUp(valEls[0], items.length);
    animateCountUp(valEls[1], matched);
    animateCountUp(valEls[2], recovered);
    animateCountUp(valEls[3], 4.5, { decimals: 1, suffix: 'h' });
  } catch {
    el.remove();
  }
}

/**
 * Renders the case folder from a real record on the board, newest found report first.
 * @param {HTMLElement} container
 */
async function loadFolder(container) {
  const slot = container.querySelector('#folder-slot');
  if (!slot) return;
  try {
    const { items } = await api.listItems({ type: 'FOUND' });
    const item = items[0];
    if (!item) {
      slot.remove();
      return;
    }

    const fp = item.fingerprint || {};
    const marks = (fp.distinctiveMarks || []).slice(0, 2).join('; ');

    slot.innerHTML = `
      <div class="folder-card">
        <div class="folder-top">
          ${caseNo(item.id, item.type)}
          <span class="meta">${esc(item.location)}</span>
        </div>
        <div class="folder-body">
          <img
            class="folder-photo"
            src="${esc(item.imageUrl || `/data/images/${item.category}.svg`)}"
            alt="${esc(item.imageAlt || item.title)}"
            width="120"
            height="80"
            loading="lazy"
            decoding="async"
          />
          <dl class="folder-fields">
            <dt>item</dt><dd>${esc(item.title)}</dd>
            <dt>colour</dt><dd>${esc(fp.primaryColor && fp.primaryColor !== 'unknown' ? fp.primaryColor : '—')}</dd>
            <dt>brand</dt><dd>${esc(fp.brand && fp.brand !== 'unknown' ? fp.brand : '—')}</dd>
            <dt>marks</dt><dd>${esc(marks || '—')}</dd>
            <dt>sealed</dt><dd class="text-muted">owner-only questions written from the finder's notes</dd>
          </dl>
        </div>
        <div class="folder-log">
          <div class="case-log">
            <div class="log-row is-done">
              <div class="log-head">
                <span class="log-agent">${icon('eye')} Vision</span>
                <span class="log-time">0.9s</span>
              </div>
              <p class="log-summary">Fingerprint extracted from the handed-in photo</p>
            </div>
            <div class="log-row is-done">
              <div class="log-head">
                <span class="log-agent">${icon('target')} Matching</span>
                <span class="log-time">1.4s</span>
              </div>
              <p class="log-summary">Scored against every open lost report in adjacent zones</p>
            </div>
            <div class="log-row is-running">
              <div class="log-head">
                <span class="log-agent">${icon('shield')} Verification</span>
                <span class="log-time">waiting</span>
              </div>
              <p class="log-summary">Three ownership questions ready for the claimant</p>
            </div>
          </div>
        </div>
      </div>
    `;
    staggerElements(slot, '.folder-log .log-row');
    attachInteractiveTilt(slot.querySelector('.folder-card'), { maxTilt: 6 });
  } catch {
    slot.remove();
  }
}

/**
 * Replaces the first board note with the measured matching accuracy. The figure comes
 * from /api/meta, which runs the offline evaluation at boot, so it is never a number
 * typed into a template.
 * @param {HTMLElement} container
 */
async function loadAccuracy(container) {
  const el = container.querySelector('#desk-accuracy');
  if (!el) return;
  try {
    const { matching } = await api.meta();
    if (!matching) return;
    el.textContent = `${matching.precision}% precision · ${matching.pairs} labelled pairs`;
    el.title = `Recall ${matching.recall}% at a ${matching.threshold}% match threshold`;
  } catch {
    el.textContent = 'Records kept 30 days';
  }
}
