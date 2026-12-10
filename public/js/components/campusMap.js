import { esc } from '../api.js';

/**
 * Fallback NIAT SVYASA adjacency graph mirroring server/config.js CAMPUS_ADJACENCY.
 * Used if /api/meta adjacency is not passed explicitly.
 */
export const DEFAULT_CAMPUS_ADJACENCY = {
  'Central Library': ['Academic Block A', 'Innovation Lab', 'Admin Block', 'Canteen & Food Court'],
  'Academic Block A': ['Central Library', 'Academic Block B', 'Innovation Lab', 'Main Auditorium'],
  'Academic Block B': ['Academic Block A', 'Innovation Lab', 'Canteen & Food Court', 'Yoga Hall'],
  'Innovation Lab': ['Central Library', 'Academic Block A', 'Academic Block B'],
  'Canteen & Food Court': [
    'Central Library',
    'Academic Block B',
    'Boys Hostel',
    'Girls Hostel',
    'Sports Complex',
  ],
  'Main Auditorium': ['Academic Block A', 'Admin Block', 'Security Desk (Main Gate)', 'Yoga Hall'],
  'Yoga Hall': ['Academic Block B', 'Main Auditorium', 'Sports Complex', 'Girls Hostel'],
  'Sports Complex': ['Canteen & Food Court', 'Yoga Hall', 'Boys Hostel'],
  'Boys Hostel': ['Canteen & Food Court', 'Sports Complex', 'Security Desk (Main Gate)'],
  'Girls Hostel': ['Canteen & Food Court', 'Yoga Hall', 'Admin Block'],
  'Admin Block': ['Central Library', 'Main Auditorium', 'Security Desk (Main Gate)', 'Girls Hostel'],
  'Security Desk (Main Gate)': ['Admin Block', 'Main Auditorium', 'Boys Hostel'],
};

/**
 * Schematic coordinates (920 x 420) for each of the 12 NIAT SVYASA campus zones.
 */
const ZONE_LAYOUT = [
  { name: 'Central Library', short: 'Central Library', x: 185, y: 84 },
  { name: 'Innovation Lab', short: 'Innovation Lab', x: 405, y: 72 },
  { name: 'Academic Block A', short: 'Academic Blk A', x: 625, y: 82 },
  { name: 'Academic Block B', short: 'Academic Blk B', x: 808, y: 146 },
  { name: 'Admin Block', short: 'Admin Block', x: 118, y: 222 },
  { name: 'Canteen & Food Court', short: 'Canteen & Food', x: 425, y: 214 },
  { name: 'Main Auditorium', short: 'Main Auditorium', x: 632, y: 220 },
  { name: 'Yoga Hall', short: 'Yoga Hall', x: 808, y: 286 },
  { name: 'Security Desk (Main Gate)', short: 'Security Gate', x: 148, y: 352, isGate: true },
  { name: 'Girls Hostel', short: 'Girls Hostel', x: 342, y: 348 },
  { name: 'Boys Hostel', short: 'Boys Hostel', x: 534, y: 354 },
  { name: 'Sports Complex', short: 'Sports Complex', x: 718, y: 356 },
];

const OPEN_STATUSES = new Set([
  'REPORTED',
  'ANALYZING',
  'MATCHING',
  'POTENTIAL_MATCH',
  'NO_MATCH_YET',
  'CLAIMED',
  'VERIFYING',
]);

/**
 * Computes per-zone lost/found/total counts from an array of items or hotspot aggregates.
 * @param {Array<object>} items
 * @param {{ onlyOpen?: boolean }} [opts]
 * @returns {Record<string, { lost: number, found: number, total: number }>}
 */
export function buildZoneCountsFromItems(items = [], { onlyOpen = true } = {}) {
  const counts = {};
  for (const z of ZONE_LAYOUT) {
    counts[z.name] = { lost: 0, found: 0, total: 0 };
  }
  for (const item of items) {
    if (onlyOpen && item.status && !OPEN_STATUSES.has(item.status)) continue;
    const bucket = counts[item.location];
    if (!bucket) continue;
    if (item.type === 'LOST') bucket.lost++;
    else if (item.type === 'FOUND') bucket.found++;
    bucket.total++;
  }
  return counts;
}

/**
 * Maps a zone's item count relative to the campus peak into a 0..3 hotspot heat level.
 * @param {number} count
 * @param {number} maxCount
 * @returns {0 | 1 | 2 | 3}
 */
function heatLevel(count, maxCount) {
  if (!count) return 0;
  if (maxCount <= 1) return 2;
  const ratio = count / maxCount;
  if (ratio >= 0.75) return 3;
  if (ratio >= 0.4) return 2;
  return 1;
}

/**
 * Builds deduplicated undirected adjacency edges from the campus adjacency map.
 * @param {Record<string, string[]>} adjacency
 */
function buildEdges(adjacency) {
  const byName = new Map(ZONE_LAYOUT.map((z) => [z.name, z]));
  const seen = new Set();
  const edges = [];

  for (const [from, neighbors] of Object.entries(adjacency || DEFAULT_CAMPUS_ADJACENCY)) {
    const a = byName.get(from);
    if (!a) continue;
    for (const to of neighbors || []) {
      const b = byName.get(to);
      if (!b) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ key, from, to, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
  }
  return edges;
}

/**
 * Renders a reusable, keyboard-accessible interactive SVG NIAT SVYASA campus map.
 *
 * @param {HTMLElement} container
 * @param {{
 *   mode?: 'filter' | 'hotspot',
 *   counts?: Record<string, { lost?: number, found?: number, total: number }>,
 *   adjacency?: Record<string, string[]>,
 *   selectedZone?: string,
 *   title?: string,
 *   subtitle?: string,
 *   onSelectZone?: (zone: string) => void
 * }} opts
 * @returns {{ setSelectedZone: (zone: string) => void, updateCounts: (counts: Record<string, { lost?: number, found?: number, total: number }>) => void }}
 */
export function renderCampusMap(container, opts = {}) {
  const mode = opts.mode || 'filter';
  const adjacency = opts.adjacency || DEFAULT_CAMPUS_ADJACENCY;
  let counts = opts.counts || {};
  let selectedZone = opts.selectedZone || '';
  let hoveredZone = '';
  const edges = buildEdges(adjacency);

  function getNeighbors(zoneName) {
    if (!zoneName) return new Set();
    return new Set(adjacency[zoneName] || []);
  }

  function render() {
    const totals = ZONE_LAYOUT.map((z) => counts[z.name]?.total || 0);
    const maxCount = Math.max(1, ...totals);
    const activeZone = hoveredZone || selectedZone;
    const activeNeighbors = getNeighbors(activeZone);

    const inspectedName = activeZone || '';
    const inspectedStats = inspectedName
      ? counts[inspectedName] || { lost: 0, found: 0, total: 0 }
      : null;
    const inspectedNeighbors = inspectedName ? adjacency[inspectedName] || [] : [];

    container.innerHTML = `
      <div class="campus-map card" role="region" aria-label="${esc(opts.title || 'NIAT SVYASA interactive campus map')}">
        <div class="cm-head">
          <div>
            <h2 class="cm-title">${esc(opts.title || 'NIAT SVYASA campus map')}</h2>
            <p class="field-hint">${esc(
              opts.subtitle ||
                (mode === 'filter'
                  ? 'Click or use arrow keys + Enter on any zone to filter open reports. Connected lines show 70% proximity neighbors.'
                  : 'Hotspot intensity across all 12 campus zones and their scoring adjacency paths.')
            )}</p>
          </div>
          <div class="cm-legend" aria-label="Hotspot intensity legend">
            <span class="cm-leg-item"><span class="cm-dot cm-heat-0"></span>Quiet</span>
            <span class="cm-leg-item"><span class="cm-dot cm-heat-1"></span>Active</span>
            <span class="cm-leg-item"><span class="cm-dot cm-heat-2"></span>Busy</span>
            <span class="cm-leg-item"><span class="cm-dot cm-heat-3"></span>Hotspot</span>
          </div>
        </div>

        <div class="cm-canvas-wrap">
          <svg
            class="cm-svg"
            viewBox="0 0 920 420"
            role="group"
            aria-label="NIAT SVYASA 12 campus zones map"
          >
            <!-- Subtle campus boundary & walkways -->
            <rect x="14" y="14" width="892" height="392" rx="18" class="cm-boundary" />

            <!-- Adjacency edges from server/config.js CAMPUS_ADJACENCY -->
            <g class="cm-edges" aria-hidden="true">
              ${edges
                .map((e) => {
                  const isLinked = activeZone && (e.from === activeZone || e.to === activeZone);
                  return `<line
                    x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}"
                    class="cm-edge ${isLinked ? 'is-linked' : ''}"
                  />`;
                })
                .join('')}
            </g>

            <!-- 12 NIAT SVYASA Campus Zone Nodes -->
            <g class="cm-nodes">
              ${ZONE_LAYOUT.map((z, idx) => {
                const stat = counts[z.name] || { lost: 0, found: 0, total: 0 };
                const heat = heatLevel(stat.total, maxCount);
                const isSelected = selectedZone === z.name;
                const isNeighbor = Boolean(activeZone && activeNeighbors.has(z.name));

                return `
                  <g
                    class="cm-node cm-heat-${heat} ${isSelected ? 'is-selected' : ''} ${isNeighbor ? 'is-neighbor' : ''}"
                    data-zone="${esc(z.name)}"
                    data-zone-idx="${idx}"
                    transform="translate(${z.x}, ${z.y})"
                    role="button"
                    tabindex="0"
                    aria-pressed="${isSelected}"
                  >
                    ${heat === 3 ? '<rect x="-78" y="-32" width="156" height="64" rx="16" class="cm-pulse-ring" />' : ''}
                    <rect x="-72" y="-27" width="144" height="54" rx="13" class="cm-node-box" />
                    <text x="0" y="-4" text-anchor="middle" class="cm-node-name">${esc(z.short)}</text>
                    <text x="0" y="14" text-anchor="middle" class="cm-node-sub">
                      ${
                        typeof stat.lost === 'number' && typeof stat.found === 'number'
                          ? `${stat.lost}L · ${stat.found}F`
                          : `${stat.total} report${stat.total === 1 ? '' : 's'}`
                      }
                    </text>
                    <g transform="translate(58, -22)">
                      <rect x="-14" y="-11" width="28" height="22" rx="11" class="cm-badge-pill" />
                      <text x="0" y="4" text-anchor="middle" class="cm-badge-num">${stat.total}</text>
                    </g>
                  </g>
                `;
              }).join('')}
            </g>
          </svg>
        </div>

        <div class="cm-inspector" aria-live="polite">
          ${
            inspectedName
              ? `
            <div class="cm-inspector-info">
              <strong class="cm-inspector-zone">${esc(inspectedName)}</strong>
              <span class="meta">
                ${inspectedStats.total} ${mode === 'filter' ? 'open' : 'total'}
                ${
                  typeof inspectedStats.lost === 'number' && typeof inspectedStats.found === 'number'
                    ? `(${inspectedStats.lost} lost · ${inspectedStats.found} found)`
                    : ''
                }
              </span>
              <span class="meta cm-adj-list">
                Adjacent (70% match proximity): ${esc(inspectedNeighbors.join(', '))}
              </span>
            </div>
            ${
              selectedZone
                ? `<button type="button" class="btn btn-outline btn-sm" id="cm-clear-btn">Clear zone</button>`
                : ''
            }
          `
              : `
            <span class="meta">
              ${
                mode === 'filter'
                  ? 'All 12 NIAT SVYASA zones shown · Select a zone to filter the board'
                  : 'Hover, focus, or click any zone to inspect adjacent campus pathways'
              }
            </span>
          `
          }
        </div>
      </div>
    `;

    bindEvents();
  }

  function selectZone(zoneName) {
    selectedZone = selectedZone === zoneName ? '' : zoneName;
    render();
    opts.onSelectZone?.(selectedZone);
  }

  function bindEvents() {
    const nodes = Array.from(container.querySelectorAll('.cm-node'));
    nodes.forEach((node) => {
      const zoneName = node.getAttribute('data-zone');
      const idx = Number(node.getAttribute('data-zone-idx'));

      node.addEventListener('click', () => selectZone(zoneName));
      node.addEventListener('mouseenter', () => {
        if (hoveredZone !== zoneName) {
          hoveredZone = zoneName;
          updateHighlightClasses();
        }
      });
      node.addEventListener('mouseleave', () => {
        if (hoveredZone) {
          hoveredZone = '';
          updateHighlightClasses();
        }
      });
      node.addEventListener('focus', () => {
        if (hoveredZone !== zoneName) {
          hoveredZone = zoneName;
          updateHighlightClasses();
        }
      });
      node.addEventListener('blur', () => {
        if (hoveredZone === zoneName) {
          hoveredZone = '';
          updateHighlightClasses();
        }
      });
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectZone(zoneName);
          // Restore keyboard focus to the same zone after re-render
          container.querySelector(`.cm-node[data-zone-idx="${idx}"]`)?.focus();
        } else if (e.key === 'Escape' && selectedZone) {
          e.preventDefault();
          selectedZone = '';
          render();
          opts.onSelectZone?.('');
          container.querySelector(`.cm-node[data-zone-idx="${idx}"]`)?.focus();
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          nodes[(idx + 1) % nodes.length]?.focus();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          nodes[(idx - 1 + nodes.length) % nodes.length]?.focus();
        } else if (e.key === 'Home') {
          e.preventDefault();
          nodes[0]?.focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          nodes[nodes.length - 1]?.focus();
        }
      });
    });

    container.querySelector('#cm-clear-btn')?.addEventListener('click', () => {
      selectedZone = '';
      render();
      opts.onSelectZone?.('');
    });
  }

  /**
   * Updates edge/neighbor highlight classes and inspector bar without rebuilding the SVG
   * so keyboard focus and hover never flicker.
   */
  function updateHighlightClasses() {
    const activeZone = hoveredZone || selectedZone;
    const neighbors = getNeighbors(activeZone);

    container.querySelectorAll('.cm-node').forEach((n) => {
      const z = n.getAttribute('data-zone');
      n.classList.toggle('is-neighbor', Boolean(activeZone && neighbors.has(z)));
    });

    container.querySelectorAll('.cm-edge').forEach((line, i) => {
      const edge = edges[i];
      if (!edge) return;
      line.classList.toggle('is-linked', Boolean(activeZone && (edge.from === activeZone || edge.to === activeZone)));
    });

    const inspector = container.querySelector('.cm-inspector');
    if (!inspector) return;
    if (activeZone) {
      const stat = counts[activeZone] || { lost: 0, found: 0, total: 0 };
      const adj = adjacency[activeZone] || [];
      inspector.innerHTML = `
        <div class="cm-inspector-info">
          <strong class="cm-inspector-zone">${esc(activeZone)}</strong>
          <span class="meta">
            ${stat.total} ${mode === 'filter' ? 'open' : 'total'}
            ${
              typeof stat.lost === 'number' && typeof stat.found === 'number'
                ? `(${stat.lost} lost · ${stat.found} found)`
                : ''
            }
          </span>
          <span class="meta cm-adj-list">
            Adjacent (70% match proximity): ${esc(adj.join(', '))}
          </span>
        </div>
        ${
          selectedZone
            ? `<button type="button" class="btn btn-outline btn-sm" id="cm-clear-btn">Clear zone</button>`
            : ''
        }
      `;
      inspector.querySelector('#cm-clear-btn')?.addEventListener('click', () => {
        selectedZone = '';
        render();
        opts.onSelectZone?.('');
      });
    } else {
      inspector.innerHTML = `
        <span class="meta">
          ${
            mode === 'filter'
              ? 'All 12 NIAT SVYASA zones shown · Select a zone to filter the board'
              : 'Hover, focus, or click any zone to inspect adjacent campus pathways'
          }
        </span>
      `;
    }
  }

  render();

  return {
    setSelectedZone(zone) {
      selectedZone = zone || '';
      render();
    },
    updateCounts(nextCounts) {
      counts = nextCounts || {};
      render();
    },
  };
}
