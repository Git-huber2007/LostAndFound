import { api, esc } from '../api.js';
import { icon } from '../icons.js';
import { renderItemCard } from '../components/itemCard.js';
import { renderCampusMap, buildZoneCountsFromItems } from '../components/campusMap.js';
import { staggerElements, attachInteractiveTilt } from '../motion.js';

/**
 * The campus board: every open report, filterable. Sealed finder notes never appear here.
 *
 * @param {HTMLElement} container
 * @param {{ meta: object, navigate: (hash: string) => void }} ctx
 */
export async function renderBrowseView(container, ctx) {
  const filters = { q: '', type: '', category: '', location: '' };

  container.innerHTML = `
    <section aria-labelledby="board-heading">
      <div class="page-head">
        <div>
          <h1 id="board-heading">Open cases</h1>
          <p class="lede">
            Every lost and handed-in report on campus. The finder's sealed notes stay on the server,
            so a description here can never be used to claim an item.
          </p>
        </div>
        <div class="btn-row">
          <a href="#report/lost" class="btn btn-primary btn-sm">${icon('plus', { size: 13 })} Lost</a>
          <a href="#report/found" class="btn btn-outline btn-sm">${icon('plus', { size: 13 })} Found</a>
        </div>
      </div>

      <div id="browse-campus-map" style="min-height: 440px">
        <div class="skeleton" style="height: 420px; border-radius: var(--r-card)"></div>
      </div>

      <div class="card filter-bar" role="search" aria-label="Filter the board">
        <div class="field">
          <label for="flt-q">Search (natural language supported)</label>
          <div style="display:flex;gap:8px">
            <input id="flt-q" type="search" placeholder='Try "black JBL earbuds near library yesterday"' style="flex:1" />
            <button type="button" id="btn-smart-search" class="btn btn-primary btn-sm" title="Parse natural-language query into structured filters">
              ${icon('search', { size: 13 })} Smart
            </button>
          </div>
        </div>
        <div class="field">
          <label for="flt-type">Kind</label>
          <select id="flt-type">
            <option value="">All</option>
            <option value="LOST">Lost</option>
            <option value="FOUND">Handed in</option>
          </select>
        </div>
        <div class="field">
          <label for="flt-category">Category</label>
          <select id="flt-category">
            <option value="">All</option>
            ${(ctx.meta?.categories || [])
              .map((c) => `<option value="${esc(c)}">${esc(c.replace(/_/g, ' '))}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label for="flt-location">Campus zone</label>
          <select id="flt-location">
            <option value="">All</option>
            ${(ctx.meta?.locations || [])
              .map((l) => `<option value="${esc(l)}">${esc(l)}</option>`)
              .join('')}
          </select>
        </div>
      </div>

      <div id="smart-filter-chips" class="chip-list" style="margin: 12px 0 4px" aria-live="polite"></div>

      <p class="meta" id="board-count" style="margin: 12px 0 12px" aria-live="polite"></p>

      <div id="board-grid" class="grid-3">
        ${'<div class="skeleton" style="height:300px"></div>'.repeat(3)}
      </div>
    </section>
  `;

  const grid = container.querySelector('#board-grid');
  const count = container.querySelector('#board-count');
  const mapMount = container.querySelector('#browse-campus-map');
  const locSelect = container.querySelector('#flt-location');
  const typeSelect = container.querySelector('#flt-type');
  const catSelect = container.querySelector('#flt-category');
  const chipsEl = container.querySelector('#smart-filter-chips');
  const smartState = { daysAgo: null, keywords: [], source: '' };

  function renderFilterChips() {
    if (!chipsEl) return;
    const chips = [];
    if (filters.type) chips.push({ key: 'type', label: `Type: ${filters.type}` });
    if (filters.category) chips.push({ key: 'category', label: `Category: ${filters.category.replace(/_/g, ' ')}` });
    if (filters.location) chips.push({ key: 'location', label: `Zone: ${filters.location}` });
    if (smartState.daysAgo) chips.push({ key: 'daysAgo', label: `Within ${smartState.daysAgo}d` });
    for (const kw of smartState.keywords) {
      chips.push({ key: `kw:${kw}`, label: `#${kw}` });
    }

    if (!chips.length) {
      chipsEl.innerHTML = '';
      return;
    }

    chipsEl.innerHTML = chips
      .map(
        (c) => `
        <button type="button" class="chip" data-remove-chip="${esc(c.key)}" aria-label="Remove ${esc(c.label)} filter" style="cursor:pointer;gap:6px">
          <span>${esc(c.label)}</span>
          <span aria-hidden="true">×</span>
        </button>
      `
      )
      .join('');

    chipsEl.querySelectorAll('[data-remove-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-remove-chip');
        if (key === 'type') {
          filters.type = '';
          if (typeSelect) typeSelect.value = '';
        } else if (key === 'category') {
          filters.category = '';
          if (catSelect) catSelect.value = '';
        } else if (key === 'location') {
          filters.location = '';
          if (locSelect) locSelect.value = '';
          campusMapCtrl?.setSelectedZone('');
        } else if (key === 'daysAgo') {
          smartState.daysAgo = null;
        } else if (key?.startsWith('kw:')) {
          const kw = key.slice(3);
          smartState.keywords = smartState.keywords.filter((k) => k !== kw);
          filters.q = smartState.keywords.join(' ');
        }
        renderFilterChips();
        load();
      });
    });
  }

  let campusMapCtrl = null;

  // Render interactive campus map with live open lost/found counts per zone
  api
    .listItems()
    .then(({ items }) => {
      if (!mapMount) return;
      campusMapCtrl = renderCampusMap(mapMount, {
        mode: 'filter',
        counts: buildZoneCountsFromItems(items, { onlyOpen: true }),
        adjacency: ctx.meta?.adjacency,
        selectedZone: filters.location,
        title: 'NIAT SVYASA campus map',
        subtitle:
          'Select any zone to filter the open board. Connected paths show adjacent zones used in 70% proximity scoring.',
        onSelectZone: (zone) => {
          filters.location = zone;
          if (locSelect) locSelect.value = zone;
          load();
        },
      });
    })
    .catch(() => {});

  async function load() {
    grid.innerHTML = '<div class="skeleton" style="height:300px"></div>'.repeat(3);
    try {
      const { items: rawItems } = await api.listItems({
        type: filters.type,
        category: filters.category,
        location: filters.location,
        q: smartState.keywords.length ? '' : filters.q,
      });

      let items = rawItems;
      if (smartState.daysAgo) {
        const cutoff = Date.now() - smartState.daysAgo * 24 * 60 * 60 * 1000;
        items = items.filter((i) => {
          const ms = Date.parse(i.dateTime || i.createdAt);
          return Number.isNaN(ms) || ms >= cutoff;
        });
      }
      if (smartState.keywords.length) {
        items = items.filter((i) => {
          const hay = [
            i.title,
            i.description,
            i.category,
            i.fingerprint?.primaryColor,
            i.fingerprint?.brand,
            ...(i.fingerprint?.keywords || []),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return smartState.keywords.some((kw) => hay.includes(kw));
        });
      }

      count.textContent = `${items.length} record${items.length === 1 ? '' : 's'}`;

      if (items.length === 0) {
        grid.innerHTML = `
          <div class="empty" style="grid-column:1/-1">
            <p style="font-weight:500">Nothing on the board matches those filters</p>
            <p class="field-hint" style="margin-top:4px">
              Clear the search, or file the report yourself
            </p>
          </div>
        `;
        return;
      }
      grid.innerHTML = items.map(renderItemCard).join('');
      staggerElements(grid, '.item-card');
      grid.querySelectorAll('.item-card').forEach((card) => attachInteractiveTilt(card, { maxTilt: 4.5 }));
    } catch (err) {
      count.textContent = '';
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(err.message)}</div>`;
    }
  }

  async function runSmartSearch() {
    const rawQ = container.querySelector('#flt-q')?.value.trim() || '';
    if (!rawQ) {
      smartState.daysAgo = null;
      smartState.keywords = [];
      filters.q = '';
      renderFilterChips();
      await load();
      return;
    }
    const smartBtn = container.querySelector('#btn-smart-search');
    if (smartBtn) smartBtn.disabled = true;
    try {
      const { parsed, items } = await api.smartSearch(rawQ);
      filters.type = parsed.type || '';
      filters.category = parsed.category || '';
      filters.location = parsed.location || '';
      filters.q = rawQ;
      smartState.daysAgo = parsed.daysAgo || null;
      smartState.keywords = parsed.keywords || [];
      smartState.source = parsed.source || '';

      if (typeSelect) typeSelect.value = filters.type;
      if (catSelect) catSelect.value = filters.category;
      if (locSelect) locSelect.value = filters.location;
      campusMapCtrl?.setSelectedZone(filters.location);

      renderFilterChips();
      count.textContent = `${items.length} record${items.length === 1 ? '' : 's'} (parsed via ${parsed.source})`;
      if (items.length === 0) {
        grid.innerHTML = `
          <div class="empty" style="grid-column:1/-1">
            <p style="font-weight:500">Nothing on the board matches those filters</p>
            <p class="field-hint" style="margin-top:4px">Remove a parsed chip above to broaden the search</p>
          </div>
        `;
      } else {
        grid.innerHTML = items.map(renderItemCard).join('');
        staggerElements(grid, '.item-card');
        grid.querySelectorAll('.item-card').forEach((card) => attachInteractiveTilt(card, { maxTilt: 4.5 }));
      }
    } finally {
      if (smartBtn) smartBtn.disabled = false;
    }
  }

  let debounce;
  const searchInput = container.querySelector('#flt-q');
  searchInput?.addEventListener('input', (e) => {
    filters.q = e.target.value.trim();
    smartState.keywords = [];
    smartState.daysAgo = null;
    renderFilterChips();
    clearTimeout(debounce);
    debounce = setTimeout(load, 260);
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(debounce);
      runSmartSearch();
    }
  });
  container.querySelector('#btn-smart-search')?.addEventListener('click', runSmartSearch);
  for (const [id, key] of [
    ['#flt-type', 'type'],
    ['#flt-category', 'category'],
    ['#flt-location', 'location'],
  ]) {
    container.querySelector(id)?.addEventListener('change', (e) => {
      filters[key] = e.target.value;
      if (key === 'location') {
        campusMapCtrl?.setSelectedZone(filters.location);
      }
      renderFilterChips();
      load();
    });
  }

  await load();
}
