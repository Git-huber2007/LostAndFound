/* global window, localStorage */
import { chromium } from 'playwright';
import lighthouse from 'lighthouse';
import { startTestServer, signIn, PERSONAS } from '../tests/helpers.js';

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

const LH_PORT = 9234;

async function main() {
  const { server, baseUrl } = await startTestServer();
  const ownerAuth = await signIn(baseUrl, PERSONAS.owner);
  const adminAuth = await signIn(baseUrl, PERSONAS.admin);

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [`--remote-debugging-port=${LH_PORT}`],
  });

  const rows = [];
  let landingUnusedCss = null;

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();

    for (const r of ROUTES) {
      const auth = r.role === 'admin' ? adminAuth : ownerAuth;
      // Prime localStorage auth for this route
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(
        ({ user, token }) => {
          localStorage.setItem('findit_user', JSON.stringify(user));
          localStorage.setItem('findit_token', token);
          localStorage.setItem('findit_theme', 'dark');
        },
        { user: auth.user, token: auth.token }
      );

      const url = `${baseUrl}/${r.hash}`;
      const result = await lighthouse(url, {
        port: LH_PORT,
        output: 'json',
        logLevel: 'error',
        onlyCategories: ['performance'],
        disableStorageReset: true,
        formFactor: 'desktop',
        screenEmulation: { mobile: false, width: 1280, height: 860, deviceScaleFactor: 1, disabled: false },
        throttling: {
          rttMs: 40,
          throughputKbps: 10240,
          cpuSlowdownMultiplier: 1,
          requestLatencyMs: 0,
          downloadThroughputKbps: 0,
          uploadThroughputKbps: 0,
        },
      });

      const lhr = result.lhr;
      const perf = Math.round((lhr.categories.performance.score || 0) * 100);
      const fcp = Math.round(lhr.audits['first-contentful-paint']?.numericValue || 0);
      const lcp = Math.round(lhr.audits['largest-contentful-paint']?.numericValue || 0);
      const cls = Number((lhr.audits['cumulative-layout-shift']?.numericValue || 0).toFixed(3));
      const tbt = Math.round(lhr.audits['total-blocking-time']?.numericValue || 0);
      const totalBytes = Math.round(lhr.audits['total-byte-weight']?.numericValue || 0);

      const resourceItems = lhr.audits['resource-summary']?.details?.items || [];
      const byType = Object.fromEntries(resourceItems.map((i) => [i.resourceType, i.transferSize || 0]));

      if (r.name === 'landing') {
        const unusedItems = lhr.audits['unused-css-rules']?.details?.items || [];
        const stylesEntry = unusedItems.find((i) => String(i.url || '').includes('styles.css'));
        if (stylesEntry) {
          landingUnusedCss = {
            totalBytes: stylesEntry.totalBytes,
            wastedBytes: stylesEntry.wastedBytes,
            wastedPercent: Number(stylesEntry.wastedPercent.toFixed(1)),
          };
        }
      }

      rows.push({
        route: r.name,
        hash: r.hash,
        perf,
        fcpMs: fcp,
        lcpMs: lcp,
        cls,
        tbtMs: tbt,
        totalKB: Number((totalBytes / 1024).toFixed(1)),
        cssKB: Number(((byType.stylesheet || 0) / 1024).toFixed(1)),
        imgKB: Number(((byType.image || 0) / 1024).toFixed(1)),
        jsKB: Number(((byType.script || 0) / 1024).toFixed(1)),
      });
    }

    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n=== LIGHTHOUSE PERFORMANCE & CORE WEB VITALS ===');
  console.table(rows);
  if (landingUnusedCss) {
    console.log('\nLanding styles.css unused CSS:', JSON.stringify(landingUnusedCss));
  }
  console.log('\nJSON_SUMMARY:' + JSON.stringify({ rows, landingUnusedCss }));

  if (process.argv.includes('--enforce')) {
    const BUDGETS = {
      minPerfScore: 95,
      maxLcpMs: 1800,
      maxCls: 0.1,
      maxTbtMs: 100,
      maxTotalKB: 400,
    };
    const failures = [];
    for (const r of rows) {
      if (r.perf < BUDGETS.minPerfScore) failures.push(`${r.route}: perf ${r.perf} < ${BUDGETS.minPerfScore}`);
      if (r.lcpMs > BUDGETS.maxLcpMs) failures.push(`${r.route}: LCP ${r.lcpMs}ms > ${BUDGETS.maxLcpMs}ms`);
      if (r.cls > BUDGETS.maxCls) failures.push(`${r.route}: CLS ${r.cls} > ${BUDGETS.maxCls}`);
      if (r.tbtMs > BUDGETS.maxTbtMs) failures.push(`${r.route}: TBT ${r.tbtMs}ms > ${BUDGETS.maxTbtMs}ms`);
      if (r.totalKB > BUDGETS.maxTotalKB) failures.push(`${r.route}: total ${r.totalKB}KB > ${BUDGETS.maxTotalKB}KB`);
    }
    if (failures.length > 0) {
      console.error('\nPerformance budget violations:\n' + failures.join('\n'));
      process.exit(1);
    }
    console.log('\nAll Lighthouse performance budgets passed.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
