import { customType, timestamp } from 'drizzle-orm/pg-core';

/**
 * Applied to every table. `updatedAt` is maintained by Drizzle on ORM updates; raw SQL
 * writes bypass it, which is acceptable because every mutation path goes through
 * lib/actions/*.
 */
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/**
 * Postgres `tsvector`. Drizzle has no built-in mapping, and full-text search needs a
 * stored generated column plus a GIN index to stay fast as findings accumulate —
 * `ILIKE '%term%'` degrades to a sequential scan.
 */
export const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector';
  },
});
