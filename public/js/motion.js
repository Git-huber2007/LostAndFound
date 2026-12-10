/**
 * Motion Index kinetic runtime for FindIt Detective.
 * Native-first (View Transitions API, Pointer 3D Tilt/Spotlight, Masked Headline Reveal,
 * Magnetic Buttons, Scroll Reveal Observer, rAF Number Ticker), respecting prefers-reduced-motion.
 */

/**
 * Returns true when the user prefers reduced motion.
 * @returns {boolean}
 */
export function isReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Animates a numeric KPI element from 0 to target (Motion Index 007-number-ticker-intro).
 * @param {HTMLElement | null} el
 * @param {number} target
 * @param {{ suffix?: string, decimals?: number, durationMs?: number }} [opts]
 */
export function animateCountUp(el, target, opts = {}) {
  if (!el) return;
  const { suffix = '', decimals = 0, durationMs = 850 } = opts;
  const numeric = Number(target);
  if (Number.isNaN(numeric) || isReducedMotion() || numeric === 0) {
    el.textContent = `${decimals ? numeric.toFixed(decimals) : Math.round(numeric)}${suffix}`;
    return;
  }

  const start = window.performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / durationMs);
    const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    const val = numeric * eased;
    el.textContent = `${decimals ? val.toFixed(decimals) : Math.round(val)}${suffix}`;
    if (t < 1) {
      window.requestAnimationFrame(step);
    }
  };
  window.requestAnimationFrame(step);
}

/**
 * Assigns sequential --i index CSS custom properties for staggered reveals.
 * @param {ParentNode | null} parent
 * @param {string} selector
 */
export function staggerElements(parent, selector) {
  if (!parent) return;
  parent.querySelectorAll(selector).forEach((el, idx) => {
    el.style.setProperty('--i', String(Math.min(idx, 14)));
  });
}

/**
 * Splits a headline into word masks that rise out of clip boxes (Motion Index 004-staggered-hero).
 * Preserves full accessible text via aria-label on the heading.
 * @param {HTMLElement | null} heading
 */
export function splitHeadlineReveal(heading) {
  if (!heading || isReducedMotion() || heading.dataset.splitDone) return;
  const text = heading.textContent?.trim();
  if (!text) return;

  heading.dataset.splitDone = '1';
  heading.setAttribute('aria-label', text);
  const words = text.split(/\s+/);
  heading.innerHTML = words
    .map(
      (w, idx) =>
        `<span class="mi-word-mask" aria-hidden="true"><span class="mi-word" style="--wi:${idx}">${w}</span></span>`
    )
    .join(' ');
}

/**
 * Attaches smooth 3D perspective tilt + cursor spotlight glare (Motion Index 096-parallax-tilt-grid).
 * @param {HTMLElement | null} el
 * @param {{ maxTilt?: number }} [opts]
 */
export function attachInteractiveTilt(el, { maxTilt = 7 } = {}) {
  if (!el || isReducedMotion() || el.dataset.tiltBound) return;
  el.dataset.tiltBound = '1';
  el.classList.add('mi-tilt');

  const onMove = (e) => {
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * maxTilt * 2;
    const ry = (px - 0.5) * maxTilt * 2;
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--mx', `${Math.round(px * 100)}%`);
    el.style.setProperty('--my', `${Math.round(py * 100)}%`);
    el.classList.add('is-tilting');
  };

  const onLeave = () => {
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.classList.remove('is-tilting');
  };

  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);
}

/**
 * Attaches subtle magnetic pull toward the cursor on primary CTA buttons.
 * @param {ParentNode | null} root
 * @param {string} [selector]
 */
export function attachMagneticButtons(root, selector = '.btn-primary') {
  if (!root || isReducedMotion()) return;
  root.querySelectorAll(selector).forEach((btn) => {
    if (btn.dataset.magBound) return;
    btn.dataset.magBound = '1';
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) * 0.16;
      const dy = (e.clientY - (r.top + r.height / 2)) * 0.2;
      btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    });
    btn.addEventListener('pointerleave', () => {
      btn.style.transform = '';
    });
  });
}

/**
 * Observes [data-reveal] sections and reveals them with expo motion when entering viewport.
 * @param {ParentNode | null} root
 */
export function observeScrollReveals(root) {
  if (!root) return;
  const targets = Array.from(root.querySelectorAll('[data-reveal]'));
  if (!targets.length) return;

  if (isReducedMotion() || typeof window.IntersectionObserver === 'undefined') {
    targets.forEach((el) => el.classList.add('is-revealed'));
    return;
  }

  const io = new window.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -24px 0px' }
  );

  targets.forEach((el) => io.observe(el));
}

/**
 * Wraps a DOM state change in the native View Transitions API when supported.
 * Supports 'theme' (Motion Index 140-theme-switch-reveal circular clip-path from originEl)
 * and 'route' (smooth cross-fade/slide).
 *
 * @param {() => void | Promise<void>} updateFn
 * @param {{ kind?: 'route' | 'theme', originEl?: HTMLElement | null }} [opts]
 */
export async function withViewTransition(updateFn, opts = {}) {
  const { kind = 'route', originEl = null } = opts;

  if (!document.startViewTransition || isReducedMotion()) {
    await updateFn();
    return;
  }

  const root = document.documentElement;
  root.dataset.vtKind = kind;

  if (kind === 'theme' && originEl) {
    const rect = originEl.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const r = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );
    root.style.setProperty('--tsr-x', `${x}px`);
    root.style.setProperty('--tsr-y', `${y}px`);
    root.style.setProperty('--tsr-r', `${r}px`);
  }

  const transition = document.startViewTransition(async () => {
    await updateFn();
  });

  try {
    await transition.finished;
  } finally {
    delete root.dataset.vtKind;
    if (kind === 'theme') {
      root.style.removeProperty('--tsr-x');
      root.style.removeProperty('--tsr-y');
      root.style.removeProperty('--tsr-r');
    }
  }
}

/**
 * Mounts the interactive AI constellation background (Motion Index 143-particle-field).
 * Nodes gently drift, link nearby pairs, and glow in Electric Indigo/Amber near the pointer.
 * Automatically pauses when tab is hidden and renders a calm static frame under reduced motion.
 */
export function mountAmbientBackground() {
  const cv = document.getElementById('mi-bg-canvas');
  if (!cv || cv.dataset.mounted) return;
  cv.dataset.mounted = '1';

  const g = cv.getContext('2d');
  if (!g) return;

  const LINK = 128;
  const REACH = 150;
  let w = 0;
  let h = 0;
  let mx = -999;
  let my = -999;
  let dots = [];

  const getPalette = () => {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return isLight
      ? { dot: 'rgba(79, 70, 229, 0.35)', line: 'rgba(79, 70, 229, 0.22)', hot: '#d97706' }
      : { dot: 'rgba(148, 163, 184, 0.45)', line: 'rgba(99, 102, 241, 0.32)', hot: '#f59e0b' };
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    cv.width = Math.floor(w * dpr);
    cv.height = Math.floor(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(72, Math.max(28, Math.round((w * h) / 22000)));
    dots = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      bx: (Math.random() - 0.5) * 0.42,
      by: (Math.random() - 0.5) * 0.42,
      px: 0,
      py: 0,
    }));
    draw();
  };

  const draw = () => {
    const pal = getPalette();
    g.clearRect(0, 0, w, h);
    g.lineWidth = 1;
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i];
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > LINK) continue;
        g.globalAlpha = (1 - d / LINK) * 0.65;
        g.strokeStyle = pal.line;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
      const nearPointer = Math.hypot(a.x - mx, a.y - my) < REACH;
      g.globalAlpha = nearPointer ? 0.95 : 0.6;
      g.fillStyle = nearPointer ? pal.hot : pal.dot;
      g.beginPath();
      g.arc(a.x, a.y, nearPointer ? 2.6 : 1.7, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  };

  const step = () => {
    for (const p of dots) {
      const dx = p.x - mx;
      const dy = p.y - my;
      const d = Math.hypot(dx, dy) || 1;
      if (d < REACH) {
        const f = (1 - d / REACH) * 0.65;
        p.px += (dx / d) * f;
        p.py += (dy / d) * f;
      }
      p.px *= 0.92;
      p.py *= 0.92;
      p.x = (p.x + p.bx + p.px + w) % w;
      p.y = (p.y + p.by + p.py + h) % h;
    }
  };

  const frame = () => {
    window.requestAnimationFrame(frame);
    if (document.hidden) return;
    step();
    draw();
  };

  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', (e) => {
    mx = e.clientX;
    my = e.clientY;
  });
  window.addEventListener('pointerleave', () => {
    mx = -999;
    my = -999;
  });

  if (!isReducedMotion()) {
    window.requestAnimationFrame(frame);
  }
}
