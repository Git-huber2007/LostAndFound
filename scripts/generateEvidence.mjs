/**
 * Regenerates docs/evidence/ from real runs, so every number the README claims
 * can be traced to a file instead of taken on trust.
 *
 * Usage: npm run evidence
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from '../server/config.js';

const OUT_DIR = path.join(ROOT_DIR, 'docs/evidence');
const generatedAt = new Date().toISOString().slice(0, 10);

/**
 * Runs a command and returns its combined output, failing loudly.
 * Passed as one string with shell: true - npm is a .cmd shim on Windows, which Node
 * refuses to spawn without a shell, and an args array with a shell is deprecated.
 * Every command here is a literal in this file; nothing from outside reaches the shell.
 */
function run(label, command, args) {
  process.stdout.write(`  ${label}... `);
  const res = spawnSync([command, ...args].join(' '), {
    cwd: ROOT_DIR,
    encoding: 'utf-8',
    shell: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  const output = `${res.stdout || ''}${res.stderr || ''}`;
  if (res.status !== 0) {
    console.log('FAILED');
    console.log(output.slice(-4000));
    throw new Error(`${label} exited ${res.status}`);
  }
  console.log('ok');
  return output;
}

/** @param {string} text @param {RegExp} re */
function must(text, re, label) {
  const m = text.match(re);
  if (!m) throw new Error(`Could not read ${label} from the run output`);
  return m;
}

console.log('Regenerating docs/evidence/ from live runs:');

// 1. Test suite + coverage.
const testOut = run('test suite & coverage', 'npm', ['test']);
const testCount = Number(must(testOut, /^ℹ tests (\d+)$/m, 'test count')[1]);
const passCount = Number(must(testOut, /^ℹ pass (\d+)$/m, 'pass count')[1]);
const failCount = Number(must(testOut, /^ℹ fail (\d+)$/m, 'fail count')[1]);
if (failCount !== 0) throw new Error(`${failCount} test(s) failing - refusing to publish evidence`);

const rawCoverage = JSON.parse(
  await fs.readFile(path.join(ROOT_DIR, 'coverage/coverage-summary.json'), 'utf-8')
);
const pct = (entry) => ({
  lines: entry.lines.pct,
  branches: entry.branches.pct,
  functions: entry.functions.pct,
  statements: entry.statements.pct,
});
const perFile = {};
for (const [file, entry] of Object.entries(rawCoverage)) {
  if (file === 'total') continue;
  perFile[path.relative(ROOT_DIR, file).split(path.sep).join('/')] = pct(entry);
}

// 2. Axe WCAG 2.2 AA, both themes, every route.
const axeOut = run('axe WCAG 2.2 AA', 'node', ['scripts/axeAudit.mjs']);
const axeTotals = [...axeOut.matchAll(/^TOTAL \((\w+)\): (\d+) violation node\(s\) across (\d+) routes\.$/gm)];
if (axeTotals.length !== 2) throw new Error('Expected a dark and a light axe total');
const axe = {
  standard: 'WCAG 2.0/2.1/2.2 Level A & AA (axe-core via @axe-core/playwright)',
  routes: Number(axeTotals[0][3]),
  themes: Object.fromEntries(
    axeTotals.map(([, theme, nodes]) => [theme, { violationNodes: Number(nodes) }])
  ),
};

// 3. Lighthouse performance across every route.
const perfOut = run('Lighthouse budgets', 'node', ['scripts/perfAudit.mjs', '--enforce']);
const perf = JSON.parse(must(perfOut, /^JSON_SUMMARY:(.+)$/m, 'Lighthouse summary')[1]);

// 4. Matching evaluation harness.
const evalOut = run('matching eval harness', 'node', ['scripts/evalMatching.mjs']);
const num = (re, label) => Number(must(evalOut, re, label)[1]);
const evaluation = {
  labelledPairs: num(/Matching evaluation - (\d+) labelled pairs/, 'pair count'),
  thresholdPct: num(/threshold (\d+)%/, 'threshold'),
  precisionPct: num(/precision\s+([\d.]+)%/, 'precision'),
  recallPct: num(/recall\s+([\d.]+)%/, 'recall'),
  f1Pct: num(/F1\s+([\d.]+)%/, 'F1'),
  accuracyPct: num(/accuracy\s+([\d.]+)%/, 'accuracy'),
  confusion: {
    truePositives: num(/TP (\d+)/, 'TP'),
    falsePositives: num(/FP (\d+)/, 'FP'),
    trueNegatives: num(/TN (\d+)/, 'TN'),
    falseNegatives: num(/FN (\d+)/, 'FN'),
  },
};

await fs.mkdir(OUT_DIR, { recursive: true });
const write = (name, data) =>
  fs.writeFile(path.join(OUT_DIR, name), `${JSON.stringify(data, null, 2)}\n`, 'utf-8');

await write('coverage-summary.json', { generatedAt, total: pct(rawCoverage.total), perFile });
await write('axe-report.json', { generatedAt, ...axe });
await write('lighthouse.json', { generatedAt, routes: perf.rows });
await write('eval-results.json', { generatedAt, ...evaluation });

// summary.json is the single source of truth the README is checked against.
const summary = {
  generatedAt,
  tests: { total: testCount, passed: passCount, failed: failCount },
  coverage: pct(rawCoverage.total),
  axe: { routes: axe.routes, themes: Object.keys(axe.themes).length, violationNodes: Object.values(axe.themes).reduce((s, t) => s + t.violationNodes, 0) },
  lighthouse: {
    routes: perf.rows.length,
    minPerformance: Math.min(...perf.rows.map((r) => r.perf)),
    maxCls: Math.max(...perf.rows.map((r) => r.cls)),
  },
  matching: evaluation,
};
await write('summary.json', summary);

console.log(`\nWrote docs/evidence/ (${generatedAt})`);
console.log(`  tests ${passCount}/${testCount} passing`);
console.log(`  coverage ${summary.coverage.lines}% lines / ${summary.coverage.branches}% branches`);
console.log(`  axe ${summary.axe.violationNodes} violation nodes across ${axe.routes} routes x ${summary.axe.themes} themes`);
console.log(`  lighthouse min ${summary.lighthouse.minPerformance}, max CLS ${summary.lighthouse.maxCls}`);
console.log(`  matching F1 ${evaluation.f1Pct}%`);
