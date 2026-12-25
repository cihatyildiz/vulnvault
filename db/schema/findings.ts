import { relations, sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  assessmentTypeEnum,
  findingStatusEnum,
  retestOutcomeEnum,
  severityEnum,
} from './enums';
import { timestamps, tsvector } from './shared';
import { assessments, assessmentScopeItems } from './assessments';
import { vulnerabilityTemplates } from './knowledge-base';
import { evidenceAttachments } from './evidence';
import type { FindingCustomFields } from '@/lib/validation/custom-fields';
import type { ReferenceLink } from '@/lib/validation/common';

/*
 * Findings and the assets they affect.
 *
 * `severity_rank` is the numeric mirror of `severity` and is what every sort uses; nothing
 * orders by the enum. `custom_fields` holds the type-specific attributes as JSONB, shaped
 * by the discriminated union in `lib/validation/custom-fields.ts`, and `type` is
 * denormalised from the parent so that payload can be validated without a join.
 */

export const findings = pgTable(
  'findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    /** Human display ID (PT-001). Minted server-side, unique per assessment, never editable. */
    ref: varchar('ref', { length: 24 }).notNull(),
    /**
     * Denormalized from the parent assessment so `customFields` validates without a join,
     * and so a CUSTOM assessment can hold a differently-shaped finding.
     */
    type: assessmentTypeEnum('type').notNull(),
    title: text('title').notNull(),
    severity: severityEnum('severity').notNull().default('MEDIUM'),
    /** Derived from `severity` in lib/severity.ts. All ordering uses this, never the enum. */
    severityRank: smallint('severity_rank').notNull(),
    status: findingStatusEnum('status').notNull().default('DRAFT'),
    owner: text('owner'),

    // Markdown bodies.
    description: text('description').notNull().default(''),
    impact: text('impact').notNull().default(''),
    remediation: text('remediation').notNull().default(''),

    cweId: varchar('cwe_id', { length: 16 }),
    cvssVector: text('cvss_vector'),
    cvssScore: numeric('cvss_score', { precision: 3, scale: 1 }),
    cvssVersion: varchar('cvss_version', { length: 8 }),
    severityOverridden: boolean('severity_overridden').notNull().default(false),
    severityOverrideReason: text('severity_override_reason'),

    references: jsonb('references').$type<ReferenceLink[]>().notNull().default([]),
    customFields: jsonb('custom_fields').$type<FindingCustomFields>().notNull().default(
      // Parsed with safeParse on read, so a bare object is a safe zero value.
      {} as FindingCustomFields,
    ),

    discoveredAt: timestamp('discovered_at', { withTimezone: true }),
    remediatedAt: timestamp('remediated_at', { withTimezone: true }),

    retestOutcome: retestOutcomeEnum('retest_outcome').notNull().default('NOT_RETESTED'),
    retestAt: timestamp('retest_at', { withTimezone: true }),
    retestNotes: text('retest_notes'),

    sourceTemplateId: uuid('source_template_id').references(() => vulnerabilityTemplates.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(0),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,

    /**
     * Stored generated column for global search. `to_tsvector(regconfig, text)`
     * is immutable, which is what lets this be GENERATED ... STORED.
     */
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english',
        coalesce(title, '') || ' ' ||
        coalesce(description, '') || ' ' ||
        coalesce(impact, '') || ' ' ||
        coalesce(remediation, '') || ' ' ||
        coalesce(cwe_id, ''))`,
    ),
  },
  (t) => [
    uniqueIndex('findings_assessment_ref_uq').on(t.assessmentId, t.ref),
    // Primary workspace + report query: findings of one assessment, worst first.
    index('findings_assessment_severity_idx')
      .on(t.assessmentId, t.severityRank.desc())
      .where(sql`${t.deletedAt} is null`),
    index('findings_assessment_status_idx')
      .on(t.assessmentId, t.status)
      .where(sql`${t.deletedAt} is null`),
    index('findings_assessment_sort_idx')
      .on(t.assessmentId, t.sortOrder)
      .where(sql`${t.deletedAt} is null`),
    index('findings_type_idx').on(t.type),
    index('findings_cwe_idx').on(t.cweId),
    index('findings_template_idx').on(t.sourceTemplateId),
    index('findings_search_idx').using('gin', t.searchVector),
    // Cross-assessment severity rollups on the dashboard.
    index('findings_severity_rank_idx')
      .on(t.severityRank.desc())
      .where(sql`${t.deletedAt} is null`),
  ],
);

/** A finding routinely affects several in-scope assets. */
export const findingAssets = pgTable(
  'finding_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    findingId: uuid('finding_id')
      .notNull()
      .references(() => findings.id, { onDelete: 'cascade' }),
    scopeItemId: uuid('scope_item_id')
      .notNull()
      .references(() => assessmentScopeItems.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('finding_assets_uq').on(t.findingId, t.scopeItemId),
    index('finding_assets_scope_idx').on(t.scopeItemId),
  ],
);

export const findingsRelations = relations(findings, ({ one, many }) => ({
  assessment: one(assessments, {
    fields: [findings.assessmentId],
    references: [assessments.id],
  }),
  sourceTemplate: one(vulnerabilityTemplates, {
    fields: [findings.sourceTemplateId],
    references: [vulnerabilityTemplates.id],
  }),
  evidence: many(evidenceAttachments),
  assets: many(findingAssets),
}));

export const findingAssetsRelations = relations(findingAssets, ({ one }) => ({
  finding: one(findings, { fields: [findingAssets.findingId], references: [findings.id] }),
  scopeItem: one(assessmentScopeItems, {
    fields: [findingAssets.scopeItemId],
    references: [assessmentScopeItems.id],
  }),
}));

export type Finding = typeof findings.$inferSelect;
export type NewFinding = typeof findings.$inferInsert;
