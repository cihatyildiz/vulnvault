import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

/**
 * Next buffers a request body that passes through the proxy and, past
 * `proxyClientMaxBodySize` (10 MB unless configured), silently drops the rest. The
 * upload routes then see a cut-off multipart body. Only the running app shows this — the
 * integration suite calls the services directly — so these bodies are all over 10 MB.
 */
const MB = 1024 * 1024;

/** Sniffed as a PDF and, not being a raster image, stored byte for byte. */
function pdfOfSize(size: number): Buffer {
  return Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(size)]).subarray(0, size);
}

test('reads a backup bundle larger than 10 MB', async ({ request }) => {
  const bundle = {
    kind: 'VULNVAULT_BACKUP',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appVersion: '0.1.0',
    scope: 'INSTALL',
    projects: [],
    knowledgeBase: [],
    reportTemplates: [],
  };
  // Stored rather than deflated, so the zip on the wire is as large as its contents.
  const zip = zipSync(
    {
      'bundle.json': strToU8(JSON.stringify(bundle)),
      'uploads/00000.pdf': new Uint8Array(pdfOfSize(12 * MB)),
    },
    { level: 0 },
  );

  // A dry run unzips and validates the whole archive without writing anything. A zip
  // missing its tail has no central directory, so this cannot pass on a partial body.
  const response = await request.post('/api/backup/import?dryRun=1', {
    multipart: {
      file: { name: 'large.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) },
    },
  });

  expect(await response.json()).toMatchObject({ ok: true, dryRun: true });
  expect(response.status()).toBe(200);
});

test('stores evidence larger than 10 MB intact, and still refuses it over 15 MB', async ({
  page,
  request,
}) => {
  const title = `E2E large evidence ${Date.now()}`;

  await page.goto('/');
  await page.getByRole('button', { name: 'New security review' }).click();
  await page.getByLabel('Project title').fill(title);
  await page.getByLabel('Client / project name').fill('E2E Client');
  await page.getByLabel('Lead assessor').fill('E2E Assessor');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);
  const projectUrl = page.url();
  const assessmentId = new URL(projectUrl).pathname.split('/').pop() as string;

  const upload = (buffer: Buffer) =>
    request.post('/api/uploads', {
      multipart: {
        assessmentId,
        file: { name: 'capture.pdf', mimeType: 'application/pdf', buffer },
      },
    });

  const evidence = pdfOfSize(12 * MB);
  const accepted = await upload(evidence);
  expect(accepted.status()).toBe(201);
  expect((await accepted.json()).data).toMatchObject({
    fileSize: evidence.byteLength,
    sha256: createHash('sha256').update(evidence).digest('hex'),
  });

  // The route's own limit must be what answers, not a parse error from a short body.
  const refused = await upload(pdfOfSize(16 * MB));
  expect(refused.status()).toBe(413);

  // Purge, so repeated runs do not pile evidence onto the install.
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.waitForURL(/view=archived/);
  await page.goto(projectUrl);
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason for deletion').fill('E2E cleanup');
  await dialog.getByLabel(/Type the project title to confirm/).fill(title);
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await page.waitForURL(/\/retention/);
});
