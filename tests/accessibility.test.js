import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from '../server/config.js';
import { sanitizeValue } from '../server/middleware/security.js';

/**
 * Parses a #rgb, #rrggbb, or rgb()/rgba() CSS color into { r, g, b, a }.
 * @param {string} raw
 */
function parseColor(raw) {
  const s = raw.trim().toLowerCase();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }
  throw new Error(`Unsupported CSS color format: ${raw}`);
}

/**
 * Alpha-composites foreground color over an opaque background color.
 * @param {{r:number,g:number,b:number,a:number}} fg
 * @param {{r:number,g:number,b:number,a:number}} bg
 */
function composite(fg, bg) {
  const a = fg.a;
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

/**
 * Computes WCAG 2.2 relative luminance for an opaque RGB color.
 * @param {{r:number,g:number,b:number}} rgb
 */
function luminance({ r, g, b }) {
  const [R, G, B] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/**
 * Computes WCAG 2.2 contrast ratio between two CSS color strings (supporting rgba compositing).
 * @param {string} fgStr
 * @param {string} bgStr
 * @param {string} [underlayStr] - opaque base behind a translucent bgStr
 */
function contrastRatio(fgStr, bgStr, underlayStr) {
  let bg = parseColor(bgStr);
  if (bg.a < 1) {
    if (!underlayStr) throw new Error(`Translucent bg ${bgStr} requires an opaque underlay`);
    bg = composite(bg, parseColor(underlayStr));
  }
  let fg = parseColor(fgStr);
  if (fg.a < 1) fg = composite(fg, bg);
  const l1 = Math.max(luminance(fg), luminance(bg));
  const l2 = Math.min(luminance(fg), luminance(bg));
  return (l1 + 0.05) / (l2 + 0.05);
}

/**
 * Extracts all `--name: value;` custom properties from a top-level CSS selector block.
 * @param {string} css
 * @param {RegExp} blockRegex
 * @returns {Record<string, string>}
 */
function parseCustomProperties(css, blockRegex) {
  const props = {};
  const matches = css.matchAll(blockRegex);
  for (const match of matches) {
    const body = match[1];
    for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      props[m[1].trim()] = m[2].trim();
    }
  }
  return props;
}

/**
 * Extracts the last matching rule's property value from CSS.
 * @param {string} css
 * @param {RegExp} ruleRegex
 */
function parseLastRuleValue(css, ruleRegex) {
  let last = null;
  for (const m of css.matchAll(ruleRegex)) {
    last = m[1].trim();
  }
  return last;
}

describe('Accessibility (WCAG 2.2 AA) & Hardening', () => {
  it('index.html includes semantic landmarks, skip link, modal ARIA, and live regions', async () => {
    const html = await fs.readFile(path.join(ROOT_DIR, 'public/index.html'), 'utf-8');
    assert.match(html, /<html lang="en">/);
    assert.match(html, /class="skip-link" href="#main-content"/);
    assert.match(html, /<header[^>]+role="banner"/);
    assert.match(html, /<main[^>]+id="main-content"[^>]+tabindex="-1"/);
    assert.match(html, /<footer[^>]+role="contentinfo"/);
    assert.match(html, /role="dialog"[\s\S]*aria-modal="true"/);
    assert.match(html, /id="route-announcer"[\s\S]*aria-live="polite"/);
    assert.match(html, /id="toast-region"[\s\S]*aria-live="polite"/);
  });

  it('parsed CSS custom properties pass WCAG 2.2 AA contrast in both dark and light themes', async () => {
    const css = await fs.readFile(path.join(ROOT_DIR, 'public/css/styles.css'), 'utf-8');
    assert.match(css, /:focus-visible/);
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.match(css, /\.sr-only\s*\{/);

    const dark = parseCustomProperties(css, /(?:^|\n):root\s*\{([\s\S]*?)\n\}/g);
    const light = {
      ...dark,
      ...parseCustomProperties(css, /(?:^|\n)\[data-theme='light'\]\s*\{([\s\S]*?)\n\}/g),
    };

    // Sanity check that live stylesheet tokens were actually parsed (not hardcoded)
    assert.ok(dark['--paper'] && dark['--accent'] && dark['--ink'], 'Failed to parse :root tokens');
    assert.ok(light['--paper'] && light['--accent'] && light['--ink'], 'Failed to parse light tokens');
    assert.notEqual(dark['--paper'], light['--paper'], 'Dark and light --paper must differ');

    const darkFieldError = parseLastRuleValue(css, /(?:^|\n)\.field-error\s*\{[\s\S]*?color:\s*([^;]+);/g);
    const lightFieldError = parseLastRuleValue(
      css,
      /\[data-theme='light'\]\s+\.field-error\s*\{[\s\S]*?color:\s*([^;]+);/g
    );
    const invalidBorder = parseLastRuleValue(
      css,
      /\[aria-invalid='true'\]\s*\{[\s\S]*?border-color:\s*([^!;]+)/g
    );
    const btnPrimaryBg = parseLastRuleValue(css, /(?:^|\n)\.btn-primary\s*\{[\s\S]*?background:\s*([^!;]+)/g);
    const btnPrimaryStops = [...(btnPrimaryBg || '').matchAll(/#[0-9a-f]{3,6}/gi)].map((m) => m[0]);

    assert.ok(darkFieldError, 'Missing .field-error color');
    assert.ok(lightFieldError, 'Missing light .field-error color');
    assert.ok(invalidBorder, 'Missing [aria-invalid="true"] border-color');
    assert.ok(btnPrimaryStops.length >= 2, 'Missing .btn-primary gradient color stops');

    const failures = [];
    const check = (themeName, label, fg, bg, minRatio, underlay) => {
      const ratio = contrastRatio(fg, bg, underlay);
      if (ratio < minRatio) {
        failures.push(
          `[${themeName}] ${label}: ${ratio.toFixed(2)}:1 < ${minRatio}:1 (fg=${fg}, bg=${bg}${underlay ? `, over=${underlay}` : ''})`
        );
      }
    };

    const themes = [
      { name: 'dark', t: dark, fieldError: darkFieldError },
      { name: 'light', t: light, fieldError: lightFieldError },
    ];

    for (const { name, t, fieldError } of themes) {
      // 1. Normal text pairs (>= 4.5:1)
      for (const bgKey of ['--paper', '--surface-solid', '--surface-2']) {
        check(name, `--ink on ${bgKey}`, t['--ink'], t[bgKey], 4.5);
        check(name, `--ink-2 on ${bgKey}`, t['--ink-2'], t[bgKey], 4.5);
        check(name, `--ink-3 on ${bgKey}`, t['--ink-3'], t[bgKey], 4.5);
        check(name, `--accent-ink on ${bgKey}`, t['--accent-ink'], t[bgKey], 4.5);
        check(name, `--verified on ${bgKey}`, t['--verified'], t[bgKey], 4.5);
        check(name, `--caution on ${bgKey}`, t['--caution'], t[bgKey], 4.5);
        check(name, `--amber on ${bgKey}`, t['--amber'], t[bgKey], 4.5);
      }

      // Translucent glass surface composited over --paper
      check(name, '--ink-3 on --surface (over --paper)', t['--ink-3'], t['--surface'], 4.5, t['--paper']);

      // Status stamps (fg over translucent wash composited over --surface-solid and --surface-2)
      check(name, '.stamp-lost (--accent-ink on --accent-wash)', t['--accent-ink'], t['--accent-wash'], 4.5, t['--surface-2']);
      check(name, '.stamp-found (--verified on --verified-wash)', t['--verified'], t['--verified-wash'], 4.5, t['--surface-2']);
      check(name, '.stamp-warn (--caution on --caution-wash)', t['--caution'], t['--caution-wash'], 4.5, t['--surface-2']);

      // White text on --accent (.btn-accent) and .btn-primary gradient stops
      check(name, '#ffffff on --accent (.btn-accent)', '#ffffff', t['--accent'], 4.5);
      for (const stop of btnPrimaryStops) {
        check(name, `#ffffff on .btn-primary stop ${stop}`, '#ffffff', stop, 4.5);
      }

      // Form validation error text
      check(name, '.field-error on --surface-solid', fieldError, t['--surface-solid'], 4.5);
      check(name, '.field-error on --paper', fieldError, t['--paper'], 4.5);

      // 2. UI component & graphical object contrast (>= 3.0:1)
      check(name, 'UI --accent on --paper', t['--accent'], t['--paper'], 3.0);
      check(name, 'UI --accent on --surface-solid', t['--accent'], t['--surface-solid'], 3.0);
      check(name, 'UI --accent on --surface-2', t['--accent'], t['--surface-2'], 3.0);
      check(name, 'UI [aria-invalid] border on --surface-solid', invalidBorder, t['--surface-solid'], 3.0);
    }

    assert.equal(
      failures.length,
      0,
      `WCAG 2.2 AA contrast failures detected from live styles.css:\n${failures.join('\n')}`
    );
  });

  it('sanitizeValue strips XSS tags and blocks prototype-pollution keys', () => {
    const payload = JSON.parse(
      '{"title":"<script>alert(1)</script><b>Wallet</b>","__proto__":{"polluted":true},"constructor":{"bad":1}}'
    );
    const cleaned = sanitizeValue(payload);
    assert.equal(cleaned.title, 'Wallet');
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'constructor'), false);
    assert.equal(({}).polluted, undefined);
  });
});
