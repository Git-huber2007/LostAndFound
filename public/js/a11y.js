/**
 * WCAG 2.2 AA Accessibility utilities:
 * 1. Universal keyboard focus trap for aria-modal="true" dialogs
 * 2. Form field error wiring (aria-invalid, aria-describedby, polite live announcements)
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Sets inert on main page landmarks while a modal dialog is open.
 * @param {boolean} isInert
 */
function setPageLandmarksInert(isInert) {
  for (const id of ['app-header', 'main-content']) {
    const el = document.getElementById(id);
    if (el) el.inert = isInert;
  }
  const footer = document.querySelector('footer');
  if (footer) footer.inert = isInert;
}

/**
 * Creates a reusable WCAG 2.2 keyboard focus trap for an aria-modal="true" dialog.
 * - Moves focus into the dialog on open
 * - Cycles Tab / Shift+Tab strictly inside the dialog
 * - Closes on Escape and restores focus to the triggering element
 *
 * @param {HTMLElement | null} dialogEl
 * @param {{ onClose?: () => void, manageLandmarks?: boolean }} [opts]
 */
export function createFocusTrap(dialogEl, opts = {}) {
  let previousFocus = null;
  let active = false;
  const manageLandmarks = opts.manageLandmarks !== false;

  const getFocusable = () =>
    dialogEl ? Array.from(dialogEl.querySelectorAll(FOCUSABLE_SELECTOR)) : [];

  const handleKeyDown = (e) => {
    if (!active || !dialogEl || dialogEl.classList.contains('hidden')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      deactivate();
      opts.onClose?.();
      return;
    }

    if (e.key === 'Tab') {
      const focusable = getFocusable();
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
  };

  function activate(initialFocusEl = null) {
    if (!dialogEl) return;
    previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    active = true;
    dialogEl.classList.remove('hidden');
    if (manageLandmarks) setPageLandmarksInert(true);
    document.addEventListener('keydown', handleKeyDown, true);

    const target = initialFocusEl || getFocusable()[0];
    if (target && typeof target.focus === 'function') {
      target.focus();
    }
  }

  function deactivate() {
    if (!active) return;
    active = false;
    document.removeEventListener('keydown', handleKeyDown, true);
    dialogEl?.classList.add('hidden');
    if (manageLandmarks) setPageLandmarksInert(false);
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus();
    }
    previousFocus = null;
  }

  return { activate, deactivate, isActive: () => active };
}

/**
 * Announces a form validation message via a polite live region.
 * @param {string} message
 * @param {HTMLElement | null} [customRegion]
 */
export function announceFormError(message, customRegion = null) {
  const region = customRegion || document.getElementById('route-announcer');
  if (!region) return;
  region.textContent = '';
  setTimeout(() => {
    region.textContent = message;
  }, 20);
}

/**
 * Marks a form field invalid, renders an inline error element linked via aria-describedby,
 * and announces the message politely.
 *
 * @param {HTMLElement | null} inputEl
 * @param {string} message
 * @param {HTMLElement | null} [liveRegion]
 */
export function setFieldError(inputEl, message, liveRegion = null) {
  if (!inputEl || !inputEl.id) return;
  const errId = `${inputEl.id}-error`;
  inputEl.setAttribute('aria-invalid', 'true');

  let errEl = document.getElementById(errId);
  if (!errEl) {
    errEl = document.createElement('span');
    errEl.id = errId;
    errEl.className = 'field-error';
    inputEl.insertAdjacentElement('afterend', errEl);
  }
  errEl.textContent = message;

  const existing = (inputEl.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter(Boolean);
  if (!existing.includes(errId)) {
    existing.push(errId);
    inputEl.setAttribute('aria-describedby', existing.join(' '));
  }

  announceFormError(message, liveRegion);
}

/**
 * Clears aria-invalid and removes any linked inline error message from a form field.
 * @param {HTMLElement | null} inputEl
 */
export function clearFieldError(inputEl) {
  if (!inputEl || !inputEl.id) return;
  const errId = `${inputEl.id}-error`;
  inputEl.removeAttribute('aria-invalid');
  const errEl = document.getElementById(errId);
  if (errEl) errEl.textContent = '';

  const remaining = (inputEl.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errId);
  if (remaining.length) {
    inputEl.setAttribute('aria-describedby', remaining.join(' '));
  } else {
    inputEl.removeAttribute('aria-describedby');
  }
}

/**
 * Clears all field errors inside a form.
 * @param {HTMLFormElement | null} formEl
 */
export function clearFormErrors(formEl) {
  if (!formEl) return;
  formEl.querySelectorAll('[aria-invalid]').forEach((el) => clearFieldError(el));
}
