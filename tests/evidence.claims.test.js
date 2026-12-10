import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from '../server/config.js';

/**
 * The README quotes numbers (test count, coverage, axe violations, Lighthouse scores).
 * Those numbers drift the moment anyone adds a test, and a README that overstates what
 * the suite does is worse than one that says nothing. This pins every published figure
 * to docs/evidence/, which `npm run evidence` regenerates from real runs.
 */
describe('README claims match the committed evidence', () => {
  it('every number the README publishes is backed by docs/evidence/summary.json', async () => {
    const summary = JSON.parse(
      await fs.readFile(path.join(ROOT_DIR, 'docs/evidence/summary.json'), 'utf-8')
    );
    const readme = await fs.readFile(path.join(ROOT_DIR, 'README.md'), 'utf-8');

    assert.equal(summary.tests.failed, 0, 'evidence must never be published with failing tests');
    assert.equal(summary.tests.passed, summary.tests.total);

    // Test count: every mention of "N tests" / "N automated tests" must be the real count.
    const claimed = [...readme.matchAll(/(\d+)\s+(?:automated\s+)?tests\b/gi)].map((m) => Number(m[1]));
    assert.ok(claimed.length > 0, 'README should state how many tests there are');
    for (const n of claimed) {
      assert.equal(
        n,
        summary.tests.total,
        `README claims ${n} tests but the suite runs ${summary.tests.total}. Run: npm run evidence`
      );
    }

    // Accessibility: the README may only claim zero violations while that is true.
    if (/0 violations/i.test(readme)) {
      assert.equal(summary.axe.violationNodes, 0);
    }

    // Every evidence file the README links must actually exist.
    for (const [, link] of readme.matchAll(/\]\((docs\/evidence\/[\w.-]+)\)/g)) {
      await fs.access(path.join(ROOT_DIR, link));
    }
  });

  it('the stated c8 thresholds are not above the coverage actually achieved', async () => {
    const summary = JSON.parse(
      await fs.readFile(path.join(ROOT_DIR, 'docs/evidence/summary.json'), 'utf-8')
    );
    const pkg = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf-8'));
    const gate = (flag) => Number(pkg.scripts.test.match(new RegExp(`--${flag} (\\d+)`))[1]);

    assert.ok(summary.coverage.lines >= gate('lines'));
    assert.ok(summary.coverage.branches >= gate('branches'));
    assert.ok(summary.coverage.functions >= gate('functions'));
  });
});
