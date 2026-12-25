import { defineConfig, devices } from '@playwright/test';

/**
 * Drives the containerised app. `npm run docker:up` must be running — the suite
 * deliberately tests the real deployment rather than a separately started dev server,
 * so a container-only regression (missing Chromium, wrong bind address, unmigrated
 * schema) is caught here.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
