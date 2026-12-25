import { expect, test } from '@playwright/test';

/**
 * The unit test covers the rules; this checks that a real browser's headers meet them,
 * both ways. Nothing here writes: the upload is junk sent to a dry run.
 */
const IMPORT = '/api/backup/import?dryRun=1';

test('a foreign Host is refused', async ({ request }) => {
  const response = await request.get('/api/health', { headers: { host: 'attacker.example' } });
  expect(response.status()).toBe(403);
});

test('the app can still post to itself', async ({ page }) => {
  await page.goto('/settings');
  const status = await page.evaluate(async (url) => {
    const form = new FormData();
    form.set('file', new Blob(['not a zip']), 'x.zip');
    return (await fetch(url, { method: 'POST', body: form })).status;
  }, IMPORT);
  // Reaches the handler, which rejects the junk.
  expect(status).toBe(400);
});

test('a form posted from another origin is refused', async ({ page, baseURL }) => {
  const attacker = 'http://localhost:4999/';
  const target = new URL(IMPORT, baseURL).toString();
  await page.route(attacker, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<form method="post" enctype="multipart/form-data" action="${target}"><button>go</button></form>`,
    }),
  );
  await page.goto(attacker);

  const [response] = await Promise.all([
    page.waitForResponse(target),
    page.getByRole('button').click(),
  ]);
  expect(response.status()).toBe(403);
});
