import { icon } from './icons.js';
import { getLocale } from './i18n.js';

/**
 * Thin JSON/FormData API client for FindIt Detective backend.
 */
const TOKEN_KEY = 'findit_token';

/**
 * Stores (or clears) the session token used to authenticate API calls.
 * @param {string | null} token
 */
export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

/** @returns {string} */
export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

async function request(url, options = {}) {
  const token = getToken();
  const headers = { 'Accept-Language': getLocale(), ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.details = data.details;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  meta: () => request('/api/meta'),
  me: () => request('/api/auth/me'),
  login: (payload) =>
    request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  listItems: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
    ).toString();
    return request(`/api/items${qs ? '?' + qs : ''}`);
  },
  smartSearch: (q) => request(`/api/items/smart-search?q=${encodeURIComponent(q)}`),
  getItem: (id) => request(`/api/items/${encodeURIComponent(id)}`),
  myItems: () => request('/api/items/mine'),
  updateItem: (id, payload) =>
    request(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getPosterQr: (id) => request(`/api/items/${encodeURIComponent(id)}/poster-qr`),
  getItemMatches: (id) => request(`/api/items/${encodeURIComponent(id)}/matches`),
  createItem: (formData) =>
    request('/api/items', {
      method: 'POST',
      body: formData,
    }),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  listMatchMessages: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/messages`),
  sendMatchMessage: (matchId, body) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    }),
  claimMatch: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
  submitClaimAnswers: (claimId, answers) =>
    request(`/api/claims/${encodeURIComponent(claimId)}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers }),
    }),
  getRecovery: (matchId) => request(`/api/recovery/${encodeURIComponent(matchId)}`),
  scheduleRecovery: (matchId, selectedSlot) =>
    request(`/api/recovery/${encodeURIComponent(matchId)}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedSlot }),
    }),
  confirmRecovery: (matchId, pickupCode) =>
    request(`/api/recovery/${encodeURIComponent(matchId)}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pickupCode }),
    }),
  listNotifications: () => request('/api/notifications'),
  markNotificationRead: (id) =>
    request(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  adminStats: () => request('/api/admin/stats'),
  adminResolveClaim: (claimId, action, note = '') =>
    request(`/api/admin/claims/${encodeURIComponent(claimId)}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, note }),
    }),
  adminArchiveItem: (itemId, reason = '') =>
    request(`/api/admin/items/${encodeURIComponent(itemId)}/archive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }),
  adminExportCsv: async () => {
    const token = getToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch('/api/admin/export', { headers });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Export failed (${res.status})`);
    }
    return res.text();
  },
  runDemo: () =>
    request('/api/demo/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),

  /** The adversarial run: a false lost report filed from the public post alone. */
  runImposterDemo: () =>
    request('/api/demo/imposter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),

  meta: () => request('/api/meta'),
};

/**
 * Escapes HTML special characters to prevent XSS in template literals.
 * @param {string} str
 * @returns {string}
 */
export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATUS = {
  REPORTED: { cls: '', icon: 'file', label: 'Reported' },
  ANALYZING: { cls: 'stamp-work', icon: 'activity', label: 'Analysing' },
  MATCHING: { cls: 'stamp-work', icon: 'search', label: 'Matching' },
  POTENTIAL_MATCH: { cls: 'stamp-work', icon: 'target', label: 'Match found' },
  NO_MATCH_YET: { cls: '', icon: 'eye', label: 'Watching' },
  CLAIMED: { cls: 'stamp-warn', icon: 'shield', label: 'Claimed' },
  VERIFYING: { cls: 'stamp-warn', icon: 'shield', label: 'Verifying' },
  VERIFIED: { cls: 'stamp-found', icon: 'checkCircle', label: 'Verified' },
  HANDOVER_SCHEDULED: { cls: 'stamp-work', icon: 'calendar', label: 'Handover set' },
  RECOVERED: { cls: 'stamp-found', icon: 'check', label: 'Recovered' },
  REJECTED: { cls: 'stamp-lost', icon: 'ban', label: 'Rejected' },
  EXPIRED: { cls: '', icon: 'hourglass', label: 'Expired' },
};

/**
 * Renders a status stamp. Always an icon plus a word, never colour alone.
 * @param {string} status
 */
export function statusStamp(status) {
  const s = STATUS[status] || { cls: '', icon: 'file', label: status };
  return `<span class="stamp ${s.cls}">${icon(s.icon)}${esc(s.label)}</span>`;
}

/**
 * Renders the LOST / FOUND stamp for an item.
 * @param {string} type
 */
export function typeStamp(type) {
  return type === 'LOST'
    ? `<span class="stamp stamp-lost">${icon('search')}Lost</span>`
    : `<span class="stamp stamp-found">${icon('package')}Found</span>`;
}

/**
 * The signature detail: a record id printed as a case number.
 * @param {string} id
 * @param {string} [suffix]
 */
export function caseNo(id, suffix = '') {
  const short = String(id || '')
    .split('_')
    .pop()
    .slice(0, 6)
    .toUpperCase();
  return `<span class="case-no">Case <strong>${esc(short)}</strong>${suffix ? ` · ${esc(suffix)}` : ''}</span>`;
}

/**
 * Formats an ISO timestamp into one campus-wide date/time format.
 * @param {string} iso
 */
export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Renders the confidence read-out: one large tabular figure, no decorative ring.
 * @param {number} score
 * @param {string} [tier]
 */
export function scoreReadout(score, tier = '') {
  const pct = Math.max(0, Math.min(100, Math.round(score || 0)));
  return `
    <div class="readout" role="img" aria-label="${pct} percent match confidence">
      <span class="readout-value">${pct}<sup>%</sup></span>
      ${tier ? `<span class="meta">${esc(tier)}</span>` : ''}
    </div>
  `;
}

/**
 * Renders one labelled factor bar. The leading factor carries the accent.
 * @param {{ label: string, value: number, lead?: boolean }} params
 */
export function factorBar({ label, value, lead = false, unusedNote = 'not used' }) {
  // A null signal was never measured; its weight went to the others. Drawing it as 0%
  // would read as a failed comparison, which is a different and much worse claim.
  if (value === null || value === undefined) {
    return `
      <div class="factor is-unused">
        <span class="factor-label">${esc(label)}</span>
        <span class="factor-num">${esc(unusedNote)}</span>
        <div class="factor-track" aria-hidden="true"><div class="factor-fill" style="width:0"></div></div>
      </div>
    `;
  }
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return `
    <div class="factor ${lead ? 'is-lead' : ''}">
      <span class="factor-label">${esc(label)}</span>
      <span class="factor-num">${v}%</span>
      <div class="factor-track" role="progressbar" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(label)}">
        <div class="factor-fill" style="width:${v}%"></div>
      </div>
    </div>
  `;
}
