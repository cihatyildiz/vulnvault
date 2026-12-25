/**
 * UI and usability audit. Drives the running container, captures screenshots for visual
 * review, and reports accessibility violations, console errors and layout overflow.
 *
 * Separate from the e2e suite on purpose: that suite asserts behaviour and must stay
 * green, whereas this produces findings for a human (or model) to judge.
 *
 *   npx tsx scripts/ui-audit.ts [outputDir]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core');

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const OUT_DIR = process.argv[2] ?? path.join(process.cwd(), 'ui-audit');

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: { target: string[]; failureSummary?: string }[];
}

interface PageReport {
  name: string;
  url: string;
  viewport: string;
  consoleErrors: string[];
  pageErrors: string[];
  overflowPx: number;
  /** Elements extending past the viewport — names the cause, not just the symptom. */
  offenders: { tag: string; cls: string; right: number }[];
  violations: { id: string; impact: string; help: string; count: number; example: string }[];
}

const reports: PageReport[] = [];

async function auditPage(page: Page, name: string, viewport: string): Promise<void> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  const onConsole = (message: { type(): string; text(): string }) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  };
  const onPageError = (error: Error) => pageErrors.push(error.message);
  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  // Horizontal overflow is the single most common responsive defect and is trivially
  // measurable, unlike "does it look right".
  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );

  const offenders =
    overflowPx > 0
      ? await page.evaluate(() => {
          const vw = window.innerWidth;
          const found: { tag: string; cls: string; right: number }[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
            const rect = el.getBoundingClientRect();
            if (rect.right > vw + 1 && rect.width > 30) {
              found.push({
                tag: el.tagName.toLowerCase(),
                cls: String(el.className ?? '').slice(0, 80),
                right: Math.round(rect.right),
              });
            }
          }
          return found.sort((a, b) => b.right - a.right).slice(0, 4);
        })
      : [];

  await page.addScriptTag({ path: AXE_PATH });
  const result = (await page.evaluate(async () => {
    // @ts-expect-error injected by addScriptTag
    return await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    });
  })) as { violations: AxeViolation[] };

  reports.push({
    name,
    url: page.url().replace(BASE_URL, ''),
    viewport,
    consoleErrors,
    pageErrors,
    overflowPx,
    offenders,
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact ?? 'unknown',
      help: violation.help,
      count: violation.nodes.length,
      example: violation.nodes[0]?.target.join(' ') ?? '',
    })),
  });

  page.off('console', onConsole);
  page.off('pageerror', onPageError);
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`), fullPage: false });
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 1 });
  const page = await context.newPage();

  // ---- dashboard
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await shoot(page, '01-dashboard');
  await auditPage(page, 'Dashboard (active)', 'desktop');

  // ---- creation dialog
  await page.getByRole('button', { name: 'New security review' }).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(300);
  await shoot(page, '02-new-project-dialog');
  await auditPage(page, 'New project dialog', 'desktop');
  await page.keyboard.press('Escape');

  // ---- workspace: click the first project card
  await page.locator('a[href^="/assessments/"]').first().click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);
  await page.waitForLoadState('networkidle');
  await shoot(page, '03-workspace');
  await auditPage(page, 'Finding workspace', 'desktop');

  const workspaceUrl = page.url();

  // ---- attributes tab (the type-specific form)
  const attributesTab = page.getByRole('tab', { name: 'Attributes' });
  if (await attributesTab.count()) {
    await attributesTab.click();
    await page.waitForTimeout(300);
    await shoot(page, '04-attributes-tab');
    await auditPage(page, 'Finding attributes form', 'desktop');
  }

  // ---- cvss calculator
  const calculator = page.getByRole('button', { name: 'Calculator' });
  if (await calculator.count()) {
    await calculator.click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(300);
    await shoot(page, '04b-cvss-calculator');
    await auditPage(page, 'CVSS calculator dialog', 'desktop');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // ---- report builder + preview
  const reportLink = page.locator('a[href*="/reports/"]').first();
  if (await reportLink.count()) {
    await reportLink.click();
    await page.waitForLoadState('networkidle');
    await shoot(page, '05-report-builder');
    await auditPage(page, 'Report builder', 'desktop');

    const previewHref = await page
      .locator('a[href$="/preview"]')
      .first()
      .getAttribute('href');
    if (previewHref) {
      await page.goto(new URL(previewHref, BASE_URL).toString(), { waitUntil: 'networkidle' });
      await shoot(page, '06-report-preview');
      await auditPage(page, 'Report print preview', 'desktop');
    }
  }

  // ---- knowledge base
  await page.goto(`${BASE_URL}/knowledge-base`, { waitUntil: 'networkidle' });
  await shoot(page, '07-knowledge-base');
  await auditPage(page, 'Knowledge base', 'desktop');

  // ---- archived tab
  await page.goto(`${BASE_URL}/?view=archived`, { waitUntil: 'networkidle' });
  await auditPage(page, 'Dashboard (archived)', 'desktop');

  // ---- keyboard reachability of the primary action
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  let tabs = 0;
  let reachedNewReview = false;
  while (tabs < 25 && !reachedNewReview) {
    await page.keyboard.press('Tab');
    tabs += 1;
    reachedNewReview = await page.evaluate(
      () => document.activeElement?.textContent?.includes('New security review') ?? false,
    );
  }
  const focusVisible = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return false;
    const style = getComputedStyle(el);
    return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
  });

  // ---- mobile
  await page.setViewportSize(MOBILE);
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await shoot(page, '08-dashboard-mobile');
  await auditPage(page, 'Dashboard', 'mobile 390px');

  await page.goto(workspaceUrl, { waitUntil: 'networkidle' });
  await shoot(page, '09-workspace-mobile');
  await auditPage(page, 'Finding workspace', 'mobile 390px');

  await browser.close();

  /* ------------------------------- report ------------------------------- */
  const byImpact: Record<string, number> = {};
  for (const report of reports) {
    for (const violation of report.violations) {
      byImpact[violation.impact] = (byImpact[violation.impact] ?? 0) + violation.count;
    }
  }

  console.log('\n=== accessibility violations by impact ===');
  console.log(
    Object.keys(byImpact).length
      ? Object.entries(byImpact)
          .sort((a, b) => b[1] - a[1])
          .map(([impact, count]) => `  ${impact.padEnd(10)} ${count}`)
          .join('\n')
      : '  none',
  );

  console.log('\n=== per page ===');
  for (const report of reports) {
    const worst = report.violations.length
      ? report.violations
          .map((v) => `${v.id}(${v.impact}, ${v.count})`)
          .join(', ')
      : 'clean';
    console.log(
      `  ${report.name} [${report.viewport}]`.padEnd(46),
      `overflow=${report.overflowPx}px`.padEnd(16),
      `errors=${report.consoleErrors.length + report.pageErrors.length}`,
    );
    console.log(`      ${worst}`);
    for (const offender of report.offenders) {
      console.log(`      > overflow ${offender.right}px <${offender.tag}> ${offender.cls}`);
    }
    for (const message of [...report.consoleErrors, ...report.pageErrors].slice(0, 3)) {
      console.log(`      ! ${message.slice(0, 160)}`);
    }
  }

  console.log('\n=== keyboard ===');
  console.log(`  "New security review" reachable in ${reachedNewReview ? tabs : '>25'} tabs`);
  console.log(`  focus indicator visible on it: ${focusVisible}`);

  console.log(`\nScreenshots written to ${OUT_DIR}`);
  await writeFile(path.join(OUT_DIR, 'report.json'), JSON.stringify(reports, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
