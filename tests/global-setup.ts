import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';

/**
 * Creates the test database if it does not exist and brings it to the current schema by
 * replaying the committed migrations — the same SQL that runs against a real install,
 * so a broken migration fails the test run rather than being papered over by a
 * schema-push shortcut.
 */
export async function setup() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set for the test run');

  const parsed = new URL(url);
  const testDbName = parsed.pathname.replace(/^\//, '');
  if (!testDbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run tests against "${testDbName}" — the test database name must end in _test`,
    );
  }

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';

  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const existing = await admin.query('select 1 from pg_database where datname = $1', [
      testDbName,
    ]);
    if (existing.rowCount === 0) {
      // Identifier cannot be parameterised; the name is validated above.
      await admin.query(`create database "${testDbName}"`);
    }
  } finally {
    await admin.end();
  }

  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  } finally {
    await pool.end();
  }
}
