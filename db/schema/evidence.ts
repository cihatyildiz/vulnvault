import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  index,
  integer,
  pgTable,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { timestamps } from './shared';
import { assessments } from './assessments';
import { findings } from './findings';

/*
 * Uploaded artifacts. A row hangs off exactly one owner — a finding or the project itself
 * — which the check constraint enforces rather than trusting the caller.
 */

export const evidenceAttachments = pgTable(
  'evidence_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    findingId: uuid('finding_id').references(() => findings.id, { onDelete: 'cascade' }),
    assessmentId: uuid('assessment_id').references(() => assessments.id, {
      onDelete: 'cascade',
    }),
    /** Display only. Never used to construct a filesystem path (see lib/uploads.ts). */
    originalFileName: text('original_file_name').notNull(),
    /** Server-generated, relative to UPLOADS_DIR. */
    storedPath: text('stored_path').notNull(),
    /** Sniffed from magic bytes at ingest, not taken from the client. */
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    caption: text('caption'),
    sortOrder: integer('sort_order').notNull().default(0),
    /** Retest evidence is kept separate from the original PoC in report rendering. */
    isRetestEvidence: boolean('is_retest_evidence').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    // Evidence hangs off exactly one owner — a finding or the assessment itself.
    check(
      'evidence_single_owner_chk',
      sql`(${t.findingId} is not null)::int + (${t.assessmentId} is not null)::int = 1`,
    ),
    index('evidence_finding_idx').on(t.findingId, t.sortOrder),
    index('evidence_assessment_idx').on(t.assessmentId, t.sortOrder),
    index('evidence_sha256_idx').on(t.sha256),
  ],
);

export const evidenceAttachmentsRelations = relations(evidenceAttachments, ({ one }) => ({
  finding: one(findings, {
    fields: [evidenceAttachments.findingId],
    references: [findings.id],
  }),
  assessment: one(assessments, {
    fields: [evidenceAttachments.assessmentId],
    references: [assessments.id],
  }),
}));

export type EvidenceAttachment = typeof evidenceAttachments.$inferSelect;
export type NewEvidenceAttachment = typeof evidenceAttachments.$inferInsert;
