import { expect, test, type Page } from '@playwright/test';

/** Opens the most recently updated project, or reports that there is none to open. */
async function openFirstProject(page: Page): Promise<boolean> {
  const cards = page.locator('a[href^="/assessments/"]');
  if ((await cards.count()) === 0) return false;
  await cards.first().click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);
  return true;
}


/**
 * The guided CVSS calculator. Kept in its own file with its own project because applying
 * a vector changes the finding's derived severity, which would perturb the ordering
 * assumptions of the smoke suite.
 *
 * The answer path below is deliberately the maximum-impact one, so the expected vector
 * and score are unambiguous: 9.8 / CRITICAL.
 */
const ANSWERS = [
  'Anywhere on the internet', // AV:N
  'Every time — no special conditions', // AC:L
  'No account at all', // PR:N
  'No — the attacker acts alone', // UI:N
  'Yes — only this system is affected', // S:U
  'Yes — everything, or the most sensitive data', // C:H
  'Yes — anything, or something critical', // I:H
  'Yes — fully, or for as long as they like', // A:H
];

const EXPECTED_VECTOR = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';

test('derives a CVSS vector from plain-language answers', async ({ page }) => {
  // A fresh project and finding, so the calculator starts on question 1 with no vector.
  await page.goto('/');
  await page.getByRole('button', { name: 'New security review' }).click();
  await page.getByLabel('Project title').fill(`CVSS calculator ${Date.now()}`);
  await page.getByLabel('Client / project name').fill('Calculator Client');
  await page.getByLabel('Lead assessor').fill('Tester');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}/);

  await page.getByRole('button', { name: 'New finding' }).click();
  await page.waitForURL(/finding=/);

  await page.getByRole('button', { name: 'Calculator' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'CVSS calculator' })).toBeVisible();

  // Nothing answered yet: a fresh calculation must read 0.0 rather than implying a
  // severity nobody chose.
  await expect(dialog.getByText('0 of 8 answered')).toBeVisible();
  await expect(dialog.getByText('0.0', { exact: true })).toBeVisible();

  for (const [index, answer] of ANSWERS.entries()) {
    await expect(dialog.getByText(`Question ${index + 1} of 8`)).toBeVisible();
    await dialog.getByText(answer, { exact: true }).click();
  }

  // Answering the last question lands on the review step.
  await expect(dialog.getByText('All questions answered')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Review' })).toBeVisible();
  await expect(dialog.getByText(EXPECTED_VECTOR)).toBeVisible();
  await expect(dialog.getByText('9.8', { exact: true })).toBeVisible();

  await dialog.getByRole('button', { name: 'Use this vector' }).click();

  // The derived vector lands in the field.
  await expect(page.getByLabel('CVSS vector (v3.1 or v4.0)')).toHaveValue(EXPECTED_VECTOR);

  // A new finding defaults to MEDIUM, so a 9.8 vector diverges — the editor must say so
  // rather than letting the mismatch reach the report silently.
  await expect(page.getByText(/Scores 9\.8 \(v3\.1\) — CRITICAL/)).toBeVisible();
  await expect(page.getByText(/differs from the selected severity/)).toBeVisible();

  // Aligning the severity clears the divergence and the finding saves.
  await page.getByLabel('Severity', { exact: true }).selectOption('CRITICAL');
  await expect(page.getByText(/differs from the selected severity/)).toHaveCount(0);
  await expect(page.getByText(/^Saved/)).toBeVisible({ timeout: 15_000 });

  // Reopening reads the stored vector back into the answers rather than resetting.
  await page.reload();
  await page.getByRole('button', { name: 'Calculator' }).click();
  await expect(dialog.getByText('All questions answered')).toBeVisible();
  await expect(dialog.getByText(EXPECTED_VECTOR)).toBeVisible();
});

test('a typed vector that is not recognised is called out', async ({ page }) => {
  await page.goto('/');
  test.skip(!(await openFirstProject(page)), 'no projects seeded — run make seed');

  const field = page.getByLabel('CVSS vector (v3.1 or v4.0)');
  test.skip((await field.count()) === 0, 'no finding selected on this project');

  // The original complaint: a typo used to be silent and simply produced no score.
  await field.fill('CVSS:3.1/AV:BOGUS');
  await expect(page.getByText(/Not a recognised CVSS v3\.1 or v4\.0 vector/)).toBeVisible();
});
