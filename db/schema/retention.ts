import { date, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Proof that a project was purged. A purge hard-deletes the project, its findings,
 * evidence (rows and files), reports and their audit trail, so this row is the only thing
 * left — deliberately not a foreign key, and deliberately holding the title and client
 * name: a contractual deletion clause is answered with "engagement X for client Y was
 * deleted on Z", and nothing else about the engagement.
 */
export const purgeLog = pgTable(
  'purge_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id').notNull(),
    title: text('title').notNull(),
    clientOrProjectName: text('client_or_project_name').notNull(),
    retentionUntil: date('retention_until'),
    /** The obligation being honoured, in the assessor's words — quoted back to the client. */
    reason: text('reason').notNull(),
    actor: text('actor').notNull(),
    findingCount: integer('finding_count').notNull(),
    evidenceCount: integer('evidence_count').notNull(),
    reportCount: integer('report_count').notNull(),
    auditEntryCount: integer('audit_entry_count').notNull(),
    /** Files unlinked from the uploads directory after the rows were gone. */
    filesRemoved: integer('files_removed').notNull().default(0),
    /** Files the database referenced but the disk no longer had. */
    filesMissing: integer('files_missing').notNull().default(0),
    purgedAt: timestamp('purged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('purge_log_purged_idx').on(t.purgedAt.desc())],
);

export type PurgeRecord = typeof purgeLog.$inferSelect;
