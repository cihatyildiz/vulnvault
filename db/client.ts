import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getEnv } from '@/lib/env';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

interface Connection {
  pool: Pool;
  db: Database;
}

/**
 * One pool per process. Next's dev server re-evaluates modules on HMR, which would
 * otherwise leak a pool per edit until Postgres refuses connections.
 */
const globalForDb = globalThis as unknown as { __vulnvaultConnection?: Connection };

let current: Connection | undefined;

function connect(): Connection {
  const env = getEnv();
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    // Single-user tool: a small pool is plenty and keeps idle connections bounded.
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    // Statement timeout guards against an accidental unbounded scan wedging the UI.
    statement_timeout: 15_000,
  });
  pool.on('error', (error) => {
    console.error('[db] idle client error', error);
  });
  const connection: Connection = { pool, db: drizzle(pool, { schema }) };
  if (env.NODE_ENV !== 'production') globalForDb.__vulnvaultConnection = connection;
  return connection;
}

function connection(): Connection {
  current ??= globalForDb.__vulnvaultConnection ?? connect();
  return current;
}

/**
 * Connects on first use rather than at import. Every service takes `db` as its default
 * handle, so this stays an importable value; the Proxy defers the pool (and the
 * environment validation behind it) until the first query. That is what lets `next build`
 * evaluate the module graph with no database configured.
 */
export const db: Database = new Proxy({} as Database, {
  get(_target, property) {
    const real = connection().db;
    const value = Reflect.get(real, property, real);
    return typeof value === 'function' ? value.bind(real) : value;
  },
});

/** Lets scripts and the test harness exit without waiting on idle connections. */
export async function closePool(): Promise<void> {
  const active = current ?? globalForDb.__vulnvaultConnection;
  current = undefined;
  globalForDb.__vulnvaultConnection = undefined;
  await active?.pool.end();
}

export { schema };
