/* global window, document, localStorage */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { startTestServer, signIn, PERSONAS } from './helpers.js';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const ROUTES = [
  { name: 'landing', hash: '#home', role: 'owner' },
  { name: 'browse', hash: '#browse', role: 'owner' },
  { name: 'report', hash: '#report/lost', role: 'owner' },
  { name: 'match detail', hash: '#match/mtc_seed_01', role: 'owner' },
  { name: 'verify claim', hash: '#verify/mtc_seed_01', role: 'owner' },
  { name: 'recovery', hash: '#recovery/mtc_seed_05', role: 'owner' },
  { name: 'my cases', hash: '#my-cases', role: 'owner' },
  { name: 'notifications', hash: '#notifications', role: 'owner' },
  { name: 'admin', hash: '#admin', role: 'admin' },
];

describe('WCAG 2.2 AA Playwright + axe-core Regression Suite', () => {
  let server;
  let baseUrl;
  let browser;
  let ownerAuth;
  let adminAuth;

  before(async () => {
    ({ server, baseUrl } = await startTestServer());
    ownerAuth = await signIn(baseUrl, PERSONAS.owner);
    adminAuth = await signIn(baseUrl, PERSONAS.admin);
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  });

  after(async () => {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  });

  for (const theme of ['dark', 'light']) {
    it(`has zero axe-core WCAG 2.2 AA violations across all 9 routes (${theme} theme)`, async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      const page = await context.newPage();

      try {
        for (const r of ROUTES) {
          const auth = r.role === 'admin' ? adminAuth : ownerAuth;
          await page.goto(`${baseUrl}/${r.hash}`, { waitUntil: 'domcontentloaded' });
          await page.evaluate(
            ({ user, token, t, hash }) => {
              localStorage.setItem('findit_user', JSON.stringify(user));
              localStorage.setItem('findit_token', token);
              localStorage.setItem('findit_theme', t);
              if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
              else document.documentElement.removeAttribute('data-theme');
              if (window.location.hash !== hash) window.location.hash = hash;
            },
            { user: auth.user, token: auth.token, t: theme, hash: r.hash }
          );
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(700);

          const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
          const summary = results.violations.map(
            (v) => `${v.id} (${v.nodes.length} nodes): ${v.nodes[0]?.target?.join(' ')}`
          );
          assert.equal(
            results.violations.length,
            0,
            `[${theme}] ${r.name} (${r.hash}) had WCAG violations:\n${summary.join('\n')}`
          );
        }
      } finally {
        await context.close();
      }
    });
  }

  it('traps focus inside all 3 aria-modal dialogs, wires form errors, and supports keyboard campus map', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();

    const verifyModalTrap = async (modalId, triggerSelector) => {
      const trigger = page.locator(triggerSelector).first();
      await trigger.focus();
      await trigger.click();
      await page.waitForTimeout(150);

      const activeInside = await page.evaluate((id) =>
        Boolean(document.getElementById(id)?.contains(document.activeElement)), modalId);
      assert.equal(activeInside, true, `Focus must move inside #${modalId} on open`);

      // Shift+Tab from first focusable element must stay trapped inside modal
      await page.keyboard.press('Shift+Tab');
      const stillInside = await page.evaluate((id) =>
        Boolean(document.getElementById(id)?.contains(document.activeElement)), modalId);
      assert.equal(stillInside, true, `Focus must cycle strictly inside #${modalId}`);

      // Escape closes modal and restores focus to trigger button
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      const closed = await page.evaluate((id) =>
        document.getElementById(id)?.classList.contains('hidden'), modalId);
      const restored = await page.evaluate((sel) =>
        document.activeElement === document.querySelector(sel), triggerSelector);
      assert.equal(closed, true, `#${modalId} must close on Escape`);
      assert.equal(restored, true, `Focus must return to ${triggerSelector} after closing #${modalId}`);
    };

    try {
      // 1. #auth-modal focus trap + form aria-invalid/aria-describedby + polite live announcement
      await page.goto(`${baseUrl}/#home`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);

      await page.locator('#btn-open-auth').click();
      await page.waitForTimeout(150);
      await page.locator('#auth-name').fill('');
      await page.locator('#auth-email').fill('');
      await page.locator('#auth-form button[type="submit"]').click();
      await page.waitForTimeout(100);

      const errorWiring = await page.evaluate(() => {
        const nameEl = document.getElementById('auth-name');
        const descId = nameEl?.getAttribute('aria-describedby') || '';
        const errEl = descId ? document.getElementById(descId) : null;
        const announcer = document.getElementById('route-announcer')?.textContent || '';
        return {
          invalid: nameEl?.getAttribute('aria-invalid'),
          hasErrEl: Boolean(errEl && errEl.textContent.trim().length > 0),
          announcerHasText: announcer.trim().length > 0,
        };
      });
      assert.equal(errorWiring.invalid, 'true', 'Invalid field must set aria-invalid="true"');
      assert.equal(errorWiring.hasErrEl, true, 'Invalid field must point aria-describedby to error text');
      assert.equal(errorWiring.announcerHasText, true, 'Form error must announce via polite live region');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      await verifyModalTrap('auth-modal', '#btn-open-auth');

      // 2. #edit-item-modal on #my-cases (signed in as owner)
      await page.evaluate(({ user, token }) => {
        localStorage.setItem('findit_user', JSON.stringify(user));
        localStorage.setItem('findit_token', token);
        window.location.hash = '#my-cases';
      }, ownerAuth);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(700);
      await verifyModalTrap('edit-item-modal', 'button[data-edit-item]');

      // 3. #admin-confirm-modal on #admin (signed in as admin)
      await page.evaluate(({ user, token }) => {
        localStorage.setItem('findit_user', JSON.stringify(user));
        localStorage.setItem('findit_token', token);
        window.location.hash = '#admin';
      }, adminAuth);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(700);
      await verifyModalTrap('admin-confirm-modal', 'button[data-archive-item]');

      // 4. Campus map keyboard activation on #browse
      await page.evaluate(() => {
        window.location.hash = '#browse';
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(700);
      const firstZone = page.locator('.cm-node[role="button"][tabindex="0"]').first();
      await firstZone.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      const pressed = await page.locator('.cm-node[aria-pressed="true"]').count();
      assert.equal(pressed, 1, 'Pressing Enter on a focused campus map zone must toggle aria-pressed="true"');
    } finally {
      await context.close();
    }
  });
});
