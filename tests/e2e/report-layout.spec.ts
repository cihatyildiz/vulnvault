import sharp from 'sharp';
import { expect, test } from '@playwright/test';

/**
 * Report layouts, the cover logo, manual finding order and re-typing — the four features
 * that were the last gaps. Each is checked through the UI because each is mostly UI over
 * logic the integration suite already covers.
 */

/**
 * A real PNG, encoded by the same library the server decodes with.
 *
 * A hand-written minimal PNG is not a safe fixture here: the first version of this test
 * used one that the host's libpng accepted and the container's rejected, so the upload
 * failed with "Image could not be decoded" — correct behaviour from the app, and a test
 * that proved nothing about the feature.
 */
function logoPng(): Promise<Buffer> {
  return sharp({
    create: { width: 120, height: 40, channels: 3, background: { r: 20, g: 40, b: 90 } },
  })
    .png()
    .toBuffer();
}

test('creates a report layout and reorders its sections', async ({ page }) => {
  await page.goto('/report-templates');

  const name = `E2E layout ${Date.now()}`;
  await page.getByLabel('Layout name').fill(name);

  // The default layout starts Cover, Contents, Executive summary…
  const rows = page.locator('ol > li');
  await expect(rows.first()).toContainText('Cover page');
  await expect(rows.nth(1)).toContainText('Table of contents');

  await page.getByRole('button', { name: 'Move Table of contents down' }).click();
  await expect(rows.nth(1)).toContainText('Executive summary');
  await expect(rows.nth(2)).toContainText('Table of contents');

  // Add a custom prose section and give it a body.
  await page.getByRole('button', { name: 'Custom prose' }).click();
  const prose = rows.last();
  await expect(prose).toContainText('Custom prose');
  await prose.getByLabel('Body (Markdown)').fill('Testing was time-boxed to five days.');

  await page.getByRole('button', { name: 'Create layout' }).click();

  // It appears in the list with the new order.
  const listed = page.getByRole('link', { name: new RegExp(name) });
  await expect(listed).toBeVisible();
  await expect(listed).toContainText('Cover page · Executive summary · Table of contents');
});

test('uploads a cover logo and prints it on the report', async ({ page }) => {
  await page.goto('/');
  // Pick a project that has a report rather than whichever card is newest.
  const withReport = page.locator('a[href^="/assessments/"][data-has-report]');
  test.skip((await withReport.count()) === 0, 'no project with a report — run make seed');
  await withReport.first().click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);

  const reportLink = page.locator('a[href*="/reports/"]').first();
  await expect(reportLink).toBeVisible();
  await reportLink.click();
  await page.waitForURL(/\/reports\/[0-9a-f-]{36}/);

  await page.getByLabel('Cover logo').scrollIntoViewIfNeeded();
  await page.setInputFiles('#hf-logo-file', {
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: await logoPng(),
  });

  // The picker selects the new logo and previews it.
  await expect(page.getByLabel('Cover logo')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Save layout' }).click();
  await expect(page.getByText('Saved').last()).toBeVisible();

  // The print preview renders it from the branding endpoint.
  const previewHref = await page.locator('a[href$="/preview"]').first().getAttribute('href');
  expect(previewHref).toBeTruthy();
  await page.goto(previewHref as string);
  const logo = page.locator('.report-cover-logo');
  await expect(logo).toBeVisible();
  const src = await logo.getAttribute('src');
  expect(src).toMatch(/^\/api\/branding\/[0-9a-f-]{36}$/);

  // Served with the hardening headers a stored artifact gets.
  const response = await page.request.get(src as string);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/png');
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
});

test('reorders findings by hand and re-types one', async ({ page }) => {
  // A project of its own: reordering and re-typing both perturb assumptions elsewhere.
  await page.goto('/');
  await page.getByRole('button', { name: 'New security review' }).click();
  await page.getByLabel('Project title').fill(`E2E layout project ${Date.now()}`);
  await page.getByLabel('Client / project name').fill('Layout Client');
  await page.getByLabel('Lead assessor').fill('Tester');
  await page.getByRole('checkbox', { name: 'External Network' }).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);
  const projectUrl = page.url();

  // Two findings, so there is an order to change.
  for (const [index, severity] of ['LOW', 'CRITICAL'].entries()) {
    await page.getByRole('button', { name: 'New finding' }).click();
    await page.waitForURL(/finding=/);
    await page.getByLabel('Title', { exact: true }).fill(`Finding ${index + 1}`);
    await page.getByLabel('Severity', { exact: true }).selectOption(severity);
    await expect(page.getByText(/^Saved/)).toBeVisible({ timeout: 15_000 });
    await page.goto(projectUrl);
  }

  // Worst-first puts the critical on top.
  const items = page.locator('aside ul > li');
  await expect(items.first()).toContainText('Finding 2');

  // Manual order exposes the reorder controls.
  await page.getByLabel('Sort findings').selectOption('MANUAL');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText(/drag to reorder/)).toBeVisible();

  const firstRef = await items.first().locator('.font-mono').first().textContent();
  await page.getByRole('button', { name: /Move .* down/ }).first().click();
  await expect(async () => {
    await page.reload();
    await expect(items.last().locator('.font-mono').first()).toHaveText(firstRef ?? '');
  }).toPass({ timeout: 15_000 });

  // Re-typing: the shape changes, so the app asks before discarding attributes.
  await items.first().locator('a').click();
  await page.waitForURL(/finding=/);
  await page.getByRole('tab', { name: 'Attributes' }).click();
  await expect(page.getByLabel('Affected targets')).toBeVisible();

  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('will be cleared');
    void dialog.accept();
  });
  await page.getByLabel('Activity type').selectOption('EXTERNAL_NETWORK');

  // The attributes form is now the network one.
  await expect(page.getByLabel('Affected hosts')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('Activity type')).toHaveValue('EXTERNAL_NETWORK');
});
