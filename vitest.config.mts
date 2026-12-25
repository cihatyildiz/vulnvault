import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

config({ path: '.env.local', quiet: true });

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Integration tests run against a dedicated `vulnvault_test` database so a test run can
 * truncate freely without destroying the seeded development data an assessor is using.
 *
 * The override is applied to `process.env` as well as `test.env` because `globalSetup`
 * runs in the Vitest main process, which does not receive `test.env`.
 */
const devUrl = process.env.DATABASE_URL;
if (!devUrl) {
  throw new Error('DATABASE_URL is not set. Run: cp env.example .env.local');
}
const testDbUrl = new URL(devUrl);
testDbUrl.pathname = '/vulnvault_test';
const testUrl = testDbUrl.toString();

process.env.DATABASE_URL = testUrl;

export default defineConfig({
  resolve: {
    alias: { '@': rootDir },
  },
  /**
   * tsconfig is written for Next, so the JSX transform is pinned here rather than inherited.
   * Vite 8 transforms with Oxc, so the override goes here (the older `esbuild` option is
   * ignored).
   */
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'react' },
  },
  test: {
    environment: 'node',
    globals: false,
    // Component tests are .tsx and opt into jsdom per file with a `@vitest-environment`
    // docblock; everything else stays on node.
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/integration/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    globalSetup: ['tests/global-setup.ts'],
    // Integration tests share one database; running files in parallel would let one
    // file's truncate delete another's fixtures mid-assertion.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: testUrl,
      UPLOADS_DIR: './data/test-uploads',
      APP_BASE_URL: 'http://127.0.0.1:3000',
      NODE_ENV: 'test',
      ASSESSOR_NAME: 'test-runner',
    },
  },
});
