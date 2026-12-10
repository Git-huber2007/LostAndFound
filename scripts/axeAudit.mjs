import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const BASE = process.env.AUDIT_BASE_URL || 'http://localhost:3000';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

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

const PERSONAS = {
  owner: { name: 'Aarav Mehta', email: 'aarav.mehta@niat-svyasa.edu.in', role: 'owner' },
  admin: { name: 'Priya Kulkarni', email: 'security@niat-svyasa.edu.in', role: 'admin' },
};

async function loginApi(role) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(PERSONAS[role]),
  });
  return res.json();
}

async function runAudit(theme = 'dark') {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();

  const tokens = {
    owner: await loginApi('owner'),
    admin: await loginApi('admin'),
  };

  console.log(`\n==================== AXE-CORE WCAG 2.2 AA (${theme.toUpperCase()} THEME) ====================`);
  let grandTotalNodes = 0;

  for (const r of ROUTES) {
    const auth = tokens[r.role];
    await page.goto(`${BASE}/${r.hash}`, { waitUntil: 'domcontentloaded' });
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
    await page.waitForTimeout(900);

    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const nodeCount = results.violations.reduce((sum, v) => sum + v.nodes.length, 0);
    grandTotalNodes += nodeCount;

    console.log(`\n[${r.name}] (${r.hash}) — ${results.violations.length} rule(s), ${nodeCount} node(s)`);
    for (const v of results.violations) {
      const sample = v.nodes
        .slice(0, 2)
        .map((n) => `${n.target.join(' ')} (${n.failureSummary?.split('\n')[1]?.trim() || ''})`)
        .join(' | ');
      console.log(`  - ${v.id} [${v.impact}]: ${v.nodes.length} node(s) — ${sample}`);
    }
  }

  console.log(`\nTOTAL (${theme}): ${grandTotalNodes} violation node(s) across ${ROUTES.length} routes.`);
  await browser.close();
}

await runAudit('dark');
await runAudit('light');
