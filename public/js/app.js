import { api, setToken, getToken } from './api.js';
import { icon } from './icons.js';
import { getLocale, setLocale } from './i18n.js';
import { withViewTransition, mountAmbientBackground } from './motion.js';
import { createFocusTrap, setFieldError, clearFormErrors } from './a11y.js';
import { renderNavbar, closeNotifDropdown } from './components/navbar.js';
import { showToast } from './components/toast.js';
import { renderLandingView } from './views/landing.js';

// Track active route-level cleanup hooks so SSE streams & camera tracks detach on route change
let activeTimelineCleanup = null;
let activeRecoveryCleanup = null;

function cleanupActiveStreams() {
  if (activeTimelineCleanup) activeTimelineCleanup();
  if (activeRecoveryCleanup) activeRecoveryCleanup();
}

const PERSONAS = {
  owner: {
    id: 'usr_owner_1',
    name: 'Aarav Mehta',
    email: 'aarav.mehta@niat-svyasa.edu.in',
    role: 'owner',
  },
  finder: {
    id: 'usr_finder_1',
    name: 'Rohan Nair',
    email: 'rohan.nair@niat-svyasa.edu.in',
    role: 'finder',
  },
  admin: {
    id: 'usr_admin_1',
    name: 'Priya Kulkarni',
    email: 'security@niat-svyasa.edu.in',
    role: 'admin',
  },
};

const state = {
  // No implied identity: an unauthenticated visitor browses as a guest until they sign in.
  user: JSON.parse(localStorage.getItem('findit_user') || 'null'),
  meta: { locations: [], categories: [] },
  notifications: [],
  unreadCount: 0,
  currentRoute: 'home',
};

function applySavedTheme() {
  const saved = localStorage.getItem('findit_theme');
  if (saved === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

function toggleTheme() {
  const originEl = document.getElementById('btn-theme-toggle');
  withViewTransition(
    () => {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      if (isLight) {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('findit_theme', 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem('findit_theme', 'light');
      }
      updateHeader();
    },
    { kind: 'theme', originEl }
  );
}

async function refreshNotifications() {
  if (!state.user) {
    state.notifications = [];
    state.unreadCount = 0;
    updateHeader();
    return;
  }
  try {
    const res = await api.listNotifications();
    state.notifications = res.notifications || [];
    state.unreadCount = res.unreadCount || 0;
    updateHeader();
  } catch {
    // ignore
  }
}

export function signOut() {
  setToken(null);
  localStorage.removeItem('findit_user');
  state.user = null;
  state.notifications = [];
  state.unreadCount = 0;
  updateHeader();
  route();
}

let authTrap = null;

function openAuthModal() {
  const modal = document.getElementById('auth-modal');
  if (!modal) return;
  if (!authTrap) {
    authTrap = createFocusTrap(modal);
  }
  clearFormErrors(document.getElementById('auth-form'));
  document.getElementById('auth-name').value = state.user?.name || '';
  document.getElementById('auth-email').value = state.user?.email || '';
  document.getElementById('auth-role').value = state.user?.role || 'owner';
  authTrap.activate(document.getElementById('auth-name'));
}

function closeAuthModal() {
  authTrap?.deactivate();
}

function updateHeader() {
  renderNavbar({
    user: state.user,
    currentRoute: state.currentRoute,
    notifications: state.notifications,
    unreadCount: state.unreadCount,
    onOpenAuth: openAuthModal,
    onToggleTheme: toggleTheme,
    onRefreshNotifs: refreshNotifications,
    onSignOut: signOut,
    onLocaleChange: () => {
      updateHeader();
      route();
    },
  });
}

function navigate(hash) {
  window.location.hash = hash;
}

let hasRoutedOnce = false;

function announceRoute(main) {
  const heading = main?.querySelector('h1')?.textContent?.trim() || 'FindIt Detective';
  document.title = `${heading} — FindIt Detective`;
  const announcer = document.getElementById('route-announcer');
  if (announcer) announcer.textContent = `Navigated to ${heading}`;
}

async function route() {
  const runRoute = async () => {
    await executeRoute();
    const main = document.getElementById('main-content');
    announceRoute(main);
  };
  if (hasRoutedOnce) {
    await withViewTransition(runRoute, { kind: 'route' });
    document.getElementById('main-content')?.focus({ preventScroll: true });
  } else {
    hasRoutedOnce = true;
    await runRoute();
  }
}

async function executeRoute() {
  cleanupActiveStreams();
  closeNotifDropdown();

  const main = document.getElementById('main-content');
  const raw = (window.location.hash || '#home').replace(/^#/, '');
  const [segment, param] = raw.split('/');

  const commonCtx = {
    user: state.user,
    meta: state.meta,
    navigate,
    onRefreshNotifs: refreshNotifications,
    onOpenAuth: openAuthModal,
  };

  if (segment === 'report' && param === 'found') {
    state.currentRoute = 'report-found';
    updateHeader();
    const { renderReportFormView } = await import('./views/reportForm.js');
    renderReportFormView(main, { ...commonCtx, type: 'FOUND' });
  } else if (segment === 'report') {
    state.currentRoute = 'report-lost';
    updateHeader();
    const { renderReportFormView } = await import('./views/reportForm.js');
    renderReportFormView(main, { ...commonCtx, type: 'LOST' });
  } else if (segment === 'browse') {
    state.currentRoute = 'browse';
    updateHeader();
    const { renderBrowseView } = await import('./views/browse.js');
    await renderBrowseView(main, commonCtx);
  } else if (segment === 'timeline' && param) {
    state.currentRoute = 'timeline';
    updateHeader();
    const { renderTimelineView, cleanupTimelineStream } = await import('./components/timeline.js');
    activeTimelineCleanup = cleanupTimelineStream;
    await renderTimelineView(main, { ...commonCtx, itemId: param });
  } else if (segment === 'match' && param) {
    state.currentRoute = 'match';
    updateHeader();
    const { renderMatchDetailView } = await import('./views/matchDetail.js');
    await renderMatchDetailView(main, { ...commonCtx, matchId: param });
  } else if (segment === 'verify' && param) {
    state.currentRoute = 'verify';
    updateHeader();
    const { renderVerifyClaimView } = await import('./views/verifyClaim.js');
    await renderVerifyClaimView(main, { ...commonCtx, matchId: param });
  } else if (segment === 'recovery' && param) {
    state.currentRoute = 'recovery';
    updateHeader();
    const { renderRecoveryView, cleanupRecoveryCamera } = await import('./views/recovery.js');
    activeRecoveryCleanup = cleanupRecoveryCamera;
    await renderRecoveryView(main, { ...commonCtx, matchId: param });
  } else if (segment === 'kiosk') {
    state.currentRoute = 'kiosk';
    updateHeader();
    const { renderKioskView, cleanupRecoveryCamera } = await import('./views/recovery.js');
    activeRecoveryCleanup = cleanupRecoveryCamera;
    renderKioskView(main, commonCtx);
  } else if (segment === 'my-cases') {
    state.currentRoute = 'my-cases';
    updateHeader();
    const { renderMyCasesView } = await import('./views/myCases.js');
    await renderMyCasesView(main, commonCtx);
  } else if (segment === 'notifications') {
    state.currentRoute = 'notifications';
    updateHeader();
    if (!state.user) {
      main.innerHTML =
        '<div class="empty narrow"><p style="font-weight:500">Sign in to see your notifications</p></div>';
      openAuthModal();
    } else {
      const { renderNotificationsView } = await import('./views/notifications.js');
      await renderNotificationsView(main, commonCtx);
    }
  } else if (segment === 'admin') {
    state.currentRoute = 'admin';
    updateHeader();
    const { renderAdminDashboardView } = await import('./views/adminDashboard.js');
    await renderAdminDashboardView(main, commonCtx);
  } else {
    state.currentRoute = 'home';
    updateHeader();
    await renderLandingView(main, commonCtx);
  }
}

function bindAuthModal() {
  const closeBtn = document.getElementById('close-auth-modal');
  if (closeBtn) closeBtn.innerHTML = icon('x');
  closeBtn?.addEventListener('click', closeAuthModal);
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('auth-modal');
    if (e.key === 'Escape') {
      if (modal && !modal.classList.contains('hidden')) {
        closeAuthModal();
      } else {
        const dd = document.getElementById('notif-dropdown');
        if (dd && !dd.classList.contains('hidden')) {
          closeNotifDropdown();
          updateHeader();
          document.getElementById('btn-notif-bell')?.focus();
        }
      }
      return;
    }

    // Keyboard focus trap inside open auth modal (WCAG 2.1.2 / 2.4.3)
    if (e.key === 'Tab' && modal && !modal.classList.contains('hidden')) {
      const focusable = Array.from(
        modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  document.getElementById('auth-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'auth-modal') closeAuthModal();
  });

  document.querySelectorAll('[data-persona]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = PERSONAS[btn.getAttribute('data-persona')];
      if (!p) return;
      try {
        const { user, token } = await api.login({ name: p.name, email: p.email, role: p.role });
        setToken(token);
        state.user = user;
        localStorage.setItem('findit_user', JSON.stringify(user));
        closeAuthModal();
        await refreshNotifications();
        updateHeader();
        route();
        showToast(`Signed in as ${user.name} (${user.role})`);
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    clearFormErrors(formEl);
    const nameEl = document.getElementById('auth-name');
    const emailEl = document.getElementById('auth-email');
    const name = nameEl.value.trim();
    const email = emailEl.value.trim();
    const role = document.getElementById('auth-role').value;
    if (name.length < 2) {
      setFieldError(nameEl, 'Full name must be at least 2 characters.');
      nameEl.focus();
      return;
    }
    if (!email.includes('@')) {
      setFieldError(emailEl, 'Enter a valid campus email address.');
      emailEl.focus();
      return;
    }
    try {
      const { user, token } = await api.login({ name, email, role });
      setToken(token);
      state.user = user;
      localStorage.setItem('findit_user', JSON.stringify(user));
      closeAuthModal();
      await refreshNotifications();
      updateHeader();
      route();
      showToast(`Welcome, ${user.name}!`);
    } catch (err) {
      setFieldError(emailEl, err.message);
      showToast(err.message);
    }
  });
}

async function bootstrap() {
  setLocale(getLocale());
  applySavedTheme();
  mountAmbientBackground();
  bindAuthModal();

  document.addEventListener('click', (e) => {
    const bell = document.getElementById('btn-notif-bell');
    const dd = document.getElementById('notif-dropdown');
    if (dd && !dd.classList.contains('hidden') && !dd.contains(e.target) && !bell?.contains(e.target)) {
      closeNotifDropdown();
      updateHeader();
    }
  });

  try {
    state.meta = await api.meta();
  } catch {
    // fallback meta
  }

  // The token is the source of truth: a stale cached user is discarded.
  if (getToken()) {
    try {
      const { user } = await api.me();
      state.user = user;
      localStorage.setItem('findit_user', JSON.stringify(user));
    } catch {
      setToken(null);
      localStorage.removeItem('findit_user');
      state.user = null;
    }
  } else {
    state.user = null;
    localStorage.removeItem('findit_user');
  }

  await refreshNotifications();
  window.addEventListener('hashchange', route);
  window.addEventListener('pagehide', cleanupActiveStreams);
  await route();
}

bootstrap();
