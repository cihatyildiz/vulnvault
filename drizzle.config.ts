import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

config({ path: '.env.local', quiet: true });

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error('DATABASE_URL is not set. Run: cp env.example .env.local');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './db/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url },
  // Committed SQL migrations only — `db:push` is intentionally absent from package.json
  // so schema history stays reviewable.
  strict: true,
  verbose: true,
});
