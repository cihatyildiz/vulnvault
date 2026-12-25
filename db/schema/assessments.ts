import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { assessmentStatusEnum, assessmentTypeEnum } from './enums';
import type { ClientContact } from '@/lib/validation/contacts';
import { timestamps } from './shared';
import { findings } from './findings';
import { evidenceAttachments } from './evidence';
import { reports } from './reports';

/*
 * Projects and the things that belong to one: the selected scope of activities, the
 * structured scope items, and the project-level template variables.
 *
 * Three timestamps mean three different things. `archived_at` is "delivered, nothing
 * further to record"; `deleted_at` is "removed from the app but still stored";
 * `retention_until` is "the contract says this must be gone by".
 */

export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    clientOrProjectName: text('client_or_project_name').notNull(),
    /**
     * Primary activity — the default type for new findings and the key used to match a
     * report template. The project's full selected scope lives in
     * `assessment_activities`, and this value is always one of those rows.
     */
    type: assessmentTypeEnum('type').notNull(),
    status: assessmentStatusEnum('status').notNull().default('DRAFT'),
    leadAssessor: text('lead_assessor').notNull(),
    startDate: date('start_date'),
    endDate: date('end_date'),
    /** Markdown. Testing approach narrative used by the report METHODOLOGY section. */
    methodologySummary: text('methodology_summary'),
    /** Markdown prose only — structured scope rows live in assessment_scope_items. */
    scopeSummary: text('scope_summary'),
    /**
     * Who the report is addressed to. Held on the project so every report version
     * carries the same distribution list.
     */
    clientContacts: jsonb('client_contacts').$type<ClientContact[]>().notNull().default([]),
    /**
     * Set when the project is archived: work finished, report delivered, nothing further
     * to do. Distinct from `deletedAt`, which means removed.
     */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /**
     * Contractual deletion date. Nothing deletes automatically — the retention page lists
     * what is due and the assessor purges it deliberately — but the date is what makes
     * "delete client data 90 days after delivery" a visible obligation rather than a memory.
     */
    retentionUntil: date('retention_until'),
    /** Where the obligation comes from, e.g. "MSA §12.3 — 90 days after delivery". */
    retentionNote: text('retention_note'),
    /** Used to mint finding refs, e.g. 'PT' -> PT-001. */
    findingRefPrefix: varchar('finding_ref_prefix', { length: 8 }).notNull().default('F'),
    /** Monotonic counter for ref minting; never decremented, so deletes cannot cause reuse. */
    findingRefCounter: integer('finding_ref_counter').notNull().default(0),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('assessments_status_idx').on(t.status).where(sql`${t.deletedAt} is null`),
    index('assessments_type_idx').on(t.type).where(sql`${t.deletedAt} is null`),
    index('assessments_updated_idx').on(t.updatedAt.desc()),
    index('assessments_archived_idx')
      .on(t.archivedAt.desc())
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const assessmentScopeItems = pgTable(
  'assessment_scope_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    /** URL, IP/CIDR, repository, control area — free text by design. */
    asset: text('asset').notNull(),
    kind: text('kind'),
    inScope: boolean('in_scope').notNull().default(true),
    notes: text('notes'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [index('scope_items_assessment_idx').on(t.assessmentId, t.sortOrder)],
);

/**
 * The scope a project selected at creation: a security review is routinely a threat
 * model *and* a code review *and* graybox testing, so scope is a set, not one value.
 * Findings are constrained to the types listed here.
 */
export const assessmentActivities = pgTable(
  'assessment_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    type: assessmentTypeEnum('type').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('assessment_activities_uq').on(t.assessmentId, t.type),
    index('assessment_activities_assessment_idx').on(t.assessmentId, t.sortOrder),
  ],
);

/**
 * Project-level template variables. When a knowledge-base template is imported, these
 * fill its `{{placeholder}}` tokens automatically, so a value like the target host is
 * entered once per project rather than once per finding.
 */
export const assessmentVariables = pgTable(
  'assessment_variables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 60 }).notNull(),
    value: text('value').notNull().default(''),
    description: text('description'),
    ...timestamps,
  },
  (t) => [uniqueIndex('assessment_variables_uq').on(t.assessmentId, t.name)],
);

export const assessmentsRelations = relations(assessments, ({ many }) => ({
  findings: many(findings),
  scopeItems: many(assessmentScopeItems),
  activities: many(assessmentActivities),
  variables: many(assessmentVariables),
  evidence: many(evidenceAttachments),
  reports: many(reports),
}));

export const assessmentActivitiesRelations = relations(assessmentActivities, ({ one }) => ({
  assessment: one(assessments, {
    fields: [assessmentActivities.assessmentId],
    references: [assessments.id],
  }),
}));

export const assessmentVariablesRelations = relations(assessmentVariables, ({ one }) => ({
  assessment: one(assessments, {
    fields: [assessmentVariables.assessmentId],
    references: [assessments.id],
  }),
}));

export const assessmentScopeItemsRelations = relations(assessmentScopeItems, ({ one }) => ({
  assessment: one(assessments, {
    fields: [assessmentScopeItems.assessmentId],
    references: [assessments.id],
  }),
}));

export type Assessment = typeof assessments.$inferSelect;
export type NewAssessment = typeof assessments.$inferInsert;
export type ScopeItem = typeof assessmentScopeItems.$inferSelect;
export type AssessmentActivity = typeof assessmentActivities.$inferSelect;
export type AssessmentVariable = typeof assessmentVariables.$inferSelect;
