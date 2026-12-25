import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Accessibility gate. An earlier audit found 88 violations — 8 critical, 75 serious —
 * including an icon-only delete button with no accessible name and every type-specific
 * attribute control unlabelled. Those are fixed; this keeps them fixed.
 *
 * Critical and serious violations fail the build. Moderate and minor are reported but
 * tolerated, so a cosmetic best-practice rule cannot block a release.
 */
const AXE_PATH = path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js');

const BLOCKING_IMPACTS = new Set(['critical', 'serious']);

/** Opens the most recently updated project, or reports that there is none to open. */
async function openFirstProject(page: Page): Promise<boolean> {
  const cards = page.locator('a[href^="/assessments/"]');
  if ((await cards.count()) === 0) return false;
  await cards.first().click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);
  return true;
}


interface AxeResult {
  violations: {
    id: string;
    impact: string | null;
    help: string;
    nodes: { target: string[] }[];
  }[];
}

async function audit(page: Page, label: string): Promise<void> {
  await page.addScriptTag({ path: AXE_PATH });
  const result = (await page.evaluate(async () => {
    // @ts-expect-error axe is injected by addScriptTag
    return await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
      },
    });
  })) as AxeResult;

  const blocking = result.violations.filter((violation) =>
    BLOCKING_IMPACTS.has(violation.impact ?? ''),
  );

  const describe = blocking
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}, ${violation.nodes.length}): ${violation.help}\n` +
        violation.nodes
          .slice(0, 3)
          .map((node) => `      ${node.target.join(' ')}`)
          .join('\n'),
    )
    .join('\n  ');

  expect(blocking, `${label} has blocking accessibility violations:\n  ${describe}`).toEqual([]);

  // Horizontal overflow is the most common responsive defect and cheap to assert.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(0);
}

test.describe('accessibility', () => {
  test('dashboard, both tabs', async ({ page }) => {
    await page.goto('/');
    await audit(page, 'Dashboard (active)');

    await page.goto('/?view=archived');
    await audit(page, 'Dashboard (archived)');
  });

  test('project creation dialog', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'New security review' }).click();
    await page.getByRole('dialog').waitFor();
    await audit(page, 'New project dialog');
  });

  test('finding workspace and the attributes form', async ({ page }) => {
    await page.goto('/');
    test.skip(!(await openFirstProject(page)), 'no projects seeded — run make seed');
    await audit(page, 'Finding workspace');

    const attributes = page.getByRole('tab', { name: 'Attributes' });
    if (await attributes.count()) {
      await attributes.click();
      // The type-specific controls are generated from a registry; every one of them
      // needs a programmatically associated label.
      await audit(page, 'Finding attributes form');
    }
  });

  test('cvss calculator dialog', async ({ page }) => {
    await page.goto('/');
    test.skip(!(await openFirstProject(page)), 'no projects seeded — run make seed');

    const calculator = page.getByRole('button', { name: 'Calculator' });
    test.skip((await calculator.count()) === 0, 'no finding selected on this project');
    await calculator.click();
    await page.getByRole('dialog').waitFor();
    // Radio groups need real fieldset/legend semantics, not styled divs.
    await audit(page, 'CVSS calculator dialog');
  });

  test('report preview', async ({ page }) => {
    await page.goto('/');
    // Pick a project that actually has a report rather than the most recent one — the
    // CVSS suite leaves report-less projects on top of the list, which used to skip this.
    const withReport = page.locator('a[href^="/assessments/"][data-has-report]');
    test.skip((await withReport.count()) === 0, 'no project with a report — run make seed');
    await withReport.first().click();
    await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);

    const reportLink = page.locator('a[href*="/reports/"]').first();
    await expect(reportLink).toBeVisible();
    await reportLink.click();
    await page.waitForLoadState('networkidle');
    await audit(page, 'Report builder');

    const preview = await page.locator('a[href$="/preview"]').first().getAttribute('href');
    if (preview) {
      await page.goto(preview);
      // The risk matrix printed white text on mid-tone fills at 85% opacity, which
      // failed contrast on every cell of a client-facing document.
      await audit(page, 'Report print preview');
    }
  });

  test('retention', async ({ page }) => {
    await page.goto('/retention');
    await audit(page, 'Retention');
  });

  test('settings and report layouts', async ({ page }) => {
    await page.goto('/settings');
    await audit(page, 'Settings');

    // The sections editor is a list of reorder controls, each of which needs a name.
    await page.goto('/report-templates');
    await audit(page, 'Report layouts');
  });

  test('search results', async ({ page }) => {
    await page.goto('/search?q=injection');
    await audit(page, 'Search results');
  });

  test('knowledge base', async ({ page }) => {
    await page.goto('/knowledge-base');
    await audit(page, 'Knowledge base');
  });

  test('mobile viewport does not overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/');
    await audit(page, 'Dashboard [mobile]');

    test.skip(!(await openFirstProject(page)), 'no projects seeded — run make seed');
    await audit(page, 'Finding workspace [mobile]');
  });
});
