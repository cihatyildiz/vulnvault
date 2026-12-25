import { rm } from 'node:fs/promises';
import { afterAll } from 'vitest';
import { closePool } from '@/db/client';

/**
 * Runs per test file. Closes the shared pool so Vitest can exit, and clears artifacts
 * written by upload tests. The pool is created lazily, so for a pure unit file this is
 * a no-op.
 */
afterAll(async () => {
  await closePool().catch(() => undefined);
  await rm('./data/test-uploads', { recursive: true, force: true }).catch(() => undefined);
});
