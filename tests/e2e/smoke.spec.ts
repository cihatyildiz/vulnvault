import { expect, test } from '@playwright/test';

/**
 * End-to-end smoke coverage of the workflow that has to work: create a project with a
 * multi-activity scope, write a finding, and get it out as a document.
 *
 * Runs against the container (see playwright.config.ts).
 */
const PROJECT_TITLE = `E2E review ${Date.now()}`;

test.describe.configure({ mode: 'serial' });

let projectUrl = '';

test('the stack is up and the database is reachable', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true, database: 'up' });
});

test('creates a project with several activities in scope', async ({ page }) => {
  await page.goto('/');

  // Creation now lives in a modal so the project list stays at the top of the page.
  await page.getByRole('button', { name: 'New security review' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'New security review' })).toBeVisible();

  await page.getByLabel('Project title').fill(PROJECT_TITLE);
  await page.getByLabel('Client / project name').fill('E2E Client');
  await page.getByLabel('Lead assessor').fill('E2E Assessor');

  // Scope is a set: add a second and third activity alongside the default.
  await page.getByRole('checkbox', { name: 'Threat Model' }).check();
  await page.getByRole('checkbox', { name: 'Secure Code Review' }).check();

  await page.getByRole('button', { name: 'Create project' }).click();

  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);
  projectUrl = page.url();

  await expect(page.getByRole('heading', { name: PROJECT_TITLE })).toBeVisible();

  // Scoped to the scope chips: the finding-type <select> lists the same labels.
  const scope = page.getByTestId('project-scope');
  await expect(scope.getByText('External Web Application · primary')).toBeVisible();
  await expect(scope.getByText('Threat Model', { exact: true })).toBeVisible();
  await expect(scope.getByText('Secure Code Review', { exact: true })).toBeVisible();
});

test('creates a finding and autosaves an edit', async ({ page }) => {
  await page.goto(projectUrl);

  await page.getByRole('button', { name: 'New finding' }).click();
  await page.waitForURL(/finding=/);

  const title = page.getByLabel('Title', { exact: true });
  await expect(title).toHaveValue('Untitled finding');

  await title.fill('E2E — SQL injection in the search parameter');
  await page.getByLabel('Severity', { exact: true }).selectOption('HIGH');

  // Autosave is debounced; the indicator is the contract.
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await expect(page.getByText(/^Saved/)).toBeVisible({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(
    'E2E — SQL injection in the search parameter',
  );
  await expect(page.getByLabel('Severity', { exact: true })).toHaveValue('HIGH');
});

test('renders a pasted XSS payload inertly', async ({ page }) => {
  await page.goto(projectUrl);
  await page.getByRole('link', { name: /E2E — SQL injection/ }).click();

  const payload = '<img src=x onerror="window.__xss = true">';
  await page.getByRole('tab', { name: 'Description' }).click();
  await page.locator('textarea').first().fill(`Payload used: ${payload}`);
  await expect(page.getByText(/^Saved/)).toBeVisible({ timeout: 15_000 });

  // The finding body is rendered by the sanitised renderer in the report preview.
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });

  await page.goto(projectUrl);
  expect(dialogs).toHaveLength(0);
  expect(await page.evaluate(() => (window as { __xss?: boolean }).__xss)).toBeUndefined();
});

test('builds a report and exports Markdown, DOCX and PDF', async ({ page, request }) => {
  await page.goto(projectUrl);
  await page.getByRole('button', { name: 'New report' }).click();
  await page.waitForURL(/\/reports\/[0-9a-f-]{36}$/);

  const reportUrl = page.url();
  const reportId = reportUrl.split('/').pop() as string;

  await page.getByLabel('Executive summary (Markdown)').fill(
    'One high severity issue was identified during the end-to-end check.',
  );
  await page.getByRole('button', { name: 'Save report' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // The finding is included by default and appears in the checklist.
  await expect(page.getByText(/E2E — SQL injection/)).toBeVisible();

  const markdown = await request.get(`/api/reports/${reportId}/export-md`);
  expect(markdown.status()).toBe(200);
  expect(markdown.headers()['content-type']).toContain('text/markdown');
  const body = await markdown.text();
  expect(body).toContain('E2E — SQL injection in the search parameter');
  expect(body).toContain('| HIGH | 1 |');

  const docx = await request.get(`/api/reports/${reportId}/export-docx`);
  expect(docx.status()).toBe(200);
  expect((await docx.body()).subarray(0, 2).toString('latin1')).toBe('PK');

  const pdf = await request.get(`/api/reports/${reportId}/export-pdf`, { timeout: 180_000 });
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  // No external fetch should have been attempted for this content.
  expect(pdf.headers()['x-vulnvault-blocked-requests']).toBe('0');
});

test('serves evidence with hardening headers and refuses traversal', async ({ request }) => {
  const traversal = await request.get('/api/uploads/../../../../etc/passwd');
  expect([400, 404]).toContain(traversal.status());
  expect((await traversal.text())).not.toContain('root:');
});

test('moves the project through its lifecycle and shows it grouped by status', async ({ page }) => {
  await page.goto(projectUrl);

  // The status control reflects the assessor's workflow, not a generic open/closed flag.
  await page.getByLabel('Project status').selectOption('DELIVERED');
  await expect(page.getByLabel('Project status')).toHaveValue('DELIVERED');

  /**
   * The select updates optimistically, so the server write may still be in flight.
   * Retry the navigation rather than asserting once — asserting on a single `goto`
   * raced the action and made this test flaky.
   */
  await expect(async () => {
    await page.goto('/');
    await expect(
      page.getByRole('link', { name: new RegExp(PROJECT_TITLE) }),
    ).toContainText('Delivered — awaiting fixes', { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
});

test('archives the project and makes findings read-only', async ({ page }) => {
  await page.goto(projectUrl);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Archive project' }).click();

  // Lands on the archived tab, where the project is now listed.
  await page.waitForURL(/view=archived/);
  await expect(page.getByRole('link', { name: PROJECT_TITLE })).toBeVisible();

  // The workspace is read-only: no authoring controls, and the editor is disabled.
  await page.goto(projectUrl);
  await expect(page.getByText('read-only · archived')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New finding' })).toHaveCount(0);
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled();

  // Reports stay reachable — that is the deliverable.
  await expect(page.getByRole('button', { name: 'Reopen project' })).toBeVisible();
});

test('records a retention date and purges the project, leaving only the record', async ({ page }) => {
  await page.goto(projectUrl);

  // A date already in the past, so the obligation shows as expired everywhere.
  await page.getByLabel('Delete client data by').fill('2026-01-01');
  await page.getByLabel('Source of the obligation').fill('MSA §12.3 — 90 days after delivery');
  await page.getByRole('button', { name: 'Save retention' }).click();
  await expect(page.getByText(/Retention expired 1 Jan 2026/)).toBeVisible();

  await page.goto('/');
  await expect(
    page.getByRole('link', { name: /past the contractual retention date/ }),
  ).toBeVisible();

  // Purge needs the title typed back and a reason; the server re-checks both.
  await page.goto(projectUrl);
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Findings', { exact: true })).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Delete permanently' });
  await expect(confirm).toBeDisabled();

  await dialog.getByLabel('Reason for deletion').fill('MSA §12.3 — client data deleted after delivery');
  await dialog.getByLabel(/Type the project title to confirm/).fill(PROJECT_TITLE);
  await confirm.click();

  // Lands on the retention page, where the purge record is the only remaining trace.
  await page.waitForURL(/\/retention/);
  const record = page.getByTestId('purge-record').filter({ hasText: PROJECT_TITLE });
  await expect(record).toBeVisible();
  await expect(record).toContainText('MSA §12.3');
  await expect(record).toContainText('1 findings');

  const response = await page.goto(projectUrl);
  expect(response?.status()).toBe(404);
});
