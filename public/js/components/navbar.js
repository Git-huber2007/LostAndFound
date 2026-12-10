import { api, esc, formatDate } from '../api.js';
import { icon } from '../icons.js';
import { LOCALES, getLocale, setLocale, t } from '../i18n.js';

let dropdownOpen = false;

const NAV_ITEMS = [
  { href: '#home', labelKey: 'nav.home', key: 'home' },
  { href: '#browse', labelKey: 'nav.browse', key: 'browse' },
  { href: '#report/lost', labelKey: 'nav.reportLost', key: 'report-lost' },
  { href: '#report/found', labelKey: 'nav.reportFound', key: 'report-found' },
];

/**
 * Renders the top bar: wordmark, section links, theme toggle, notification bell,
 * and the signed-in identity. Admin links only appear for the security desk.
 *
 * @param {{
 *   user: object | null,
 *   currentRoute: string,
 *   notifications: object[],
 *   unreadCount: number,
 *   onOpenAuth: () => void,
 *   onToggleTheme: () => void,
 *   onRefreshNotifs: () => Promise<void>,
 *   onSignOut: () => void
 * }} ctx
 */
export function renderNavbar(ctx) {
  const header = document.getElementById('app-header');
  if (!header) return;

  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const activeLocale = getLocale();
  const items = [...NAV_ITEMS];
  if (ctx.user) {
    items.push({ href: '#my-cases', labelKey: 'nav.myCases', key: 'my-cases' });
  }
  if (ctx.user && ['admin', 'finder'].includes(ctx.user.role)) {
    items.push({ href: '#kiosk', labelKey: 'nav.kiosk', key: 'kiosk' });
  }
  if (ctx.user?.role === 'admin') {
    items.push({ href: '#admin', labelKey: 'nav.admin', key: 'admin' });
  }

  const recent = (ctx.notifications || []).slice(0, 5);

  header.innerHTML = `
    <div class="container nav-bar">
      <a class="brand" href="#home">
        FindIt <span class="brand-mark">L&amp;F</span>
      </a>

      <nav class="nav-links" aria-label="Primary navigation">
        ${items
          .map(
            (n) =>
              `<a class="nav-link ${ctx.currentRoute === n.key ? 'active' : ''}" href="${n.href}" ${ctx.currentRoute === n.key ? 'aria-current="page"' : ''}>${esc(t(n.labelKey))}</a>`
          )
          .join('')}
      </nav>

      <div class="nav-actions">
        <select id="lang-select" aria-label="Language" style="width:auto;padding:5px 8px;font-size:var(--t-xs);border-radius:999px">
          ${LOCALES.map(
            (l) => `<option value="${l.code}" ${activeLocale === l.code ? 'selected' : ''}>${esc(l.label)}</option>`
          ).join('')}
        </select>

        <button
          type="button"
          class="icon-btn"
          id="btn-theme-toggle"
          aria-pressed="${isDark}"
          aria-label="${isDark ? 'Switch to light theme' : 'Switch to dark theme'}"
        >${icon(isDark ? 'sun' : 'moon')}</button>

        ${
          ctx.user
            ? `
          <button
            type="button"
            class="icon-btn"
            id="btn-notif-bell"
            aria-label="Notifications, ${ctx.unreadCount || 0} unread"
            aria-expanded="${dropdownOpen}"
            aria-haspopup="true"
            aria-controls="notif-dropdown"
          >
            ${icon('bell')}
            ${ctx.unreadCount > 0 ? `<span class="badge-count" aria-hidden="true">${ctx.unreadCount}</span>` : ''}
          </button>

          <button type="button" class="btn btn-outline btn-sm" id="btn-open-auth">
            ${icon('user')} ${esc(ctx.user.name.split(' ')[0])}
            <span class="case-no">${esc(ctx.user.role)}</span>
          </button>

          <button type="button" class="icon-btn" id="btn-sign-out" aria-label="Sign out">
            ${icon('logOut')}
          </button>
        `
            : `
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-auth">${esc(t('nav.signIn'))}</button>
        `
        }

        ${
          ctx.user
            ? `
          <div
            id="notif-dropdown"
            class="notif-dropdown ${dropdownOpen ? '' : 'hidden'}"
            role="region"
            aria-label="Recent notifications"
          >
            <div class="row-between" style="margin-bottom: 8px">
              <span class="case-no">Notifications</span>
              <a href="#notifications" id="link-all-notifs" class="case-no">View all</a>
            </div>
            ${
              recent.length === 0
                ? '<p class="field-hint" style="padding: 8px 12px">Nothing yet</p>'
                : `<div class="stack-2">${recent
                    .map(
                      (n) => `
                  <a href="${esc(n.link || '#notifications')}" class="notif-item ${n.read ? '' : 'is-unread'}" data-notif-id="${esc(n.id)}">
                    <span class="notif-text">${esc(n.message)}</span>
                    <span class="meta" style="display:block;margin-top:4px">${esc(formatDate(n.createdAt))}</span>
                  </a>
                `
                    )
                    .join('')}</div>`
            }
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;

  header.querySelector('#lang-select')?.addEventListener('change', (e) => {
    setLocale(e.target.value);
    ctx.onLocaleChange?.();
  });
  header.querySelector('#btn-theme-toggle')?.addEventListener('click', ctx.onToggleTheme);
  header.querySelector('#btn-open-auth')?.addEventListener('click', ctx.onOpenAuth);
  header.querySelector('#btn-sign-out')?.addEventListener('click', ctx.onSignOut);
  header.querySelector('#btn-notif-bell')?.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdownOpen = !dropdownOpen;
    renderNavbar(ctx);
  });
  header.querySelector('#link-all-notifs')?.addEventListener('click', () => {
    dropdownOpen = false;
  });

  header.querySelectorAll('[data-notif-id]').forEach((el) => {
    el.addEventListener('click', async () => {
      dropdownOpen = false;
      try {
        await api.markNotificationRead(el.getAttribute('data-notif-id'));
        await ctx.onRefreshNotifs();
      } catch {
        // a read receipt failing is not worth interrupting navigation
      }
    });
  });
}

export function closeNotifDropdown() {
  dropdownOpen = false;
}
