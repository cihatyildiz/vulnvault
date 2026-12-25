import { relations, sql } from 'drizzle-orm';
import {
  boolean,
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
import { assessmentTypeEnum, reportStatusEnum } from './enums';
import { timestamps } from './shared';
import { assessments } from './assessments';
import { findings } from './findings';
import type { HeaderFooterConfig, SectionsConfig } from '@/lib/validation/report-config';

/** Reusable report shape. Editing one must never mutate an already-issued report. */
export const reportTemplates = pgTable(
  'report_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    /** null = applies to every assessment type. */
    assessmentType: assessmentTypeEnum('assessment_type'),
    sectionsConfig: jsonb('sections_config').$type<SectionsConfig>().notNull(),
    headerFooterConfig: jsonb('header_footer_config').$type<HeaderFooterConfig>().notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('report_templates_type_idx').on(t.assessmentType)],
);

/**
 * A concrete report instance — what `/reports/:id/preview` resolves to. `sectionsConfig`
 * is a snapshot taken at creation so template edits cannot retroactively change a
 * delivered document.
 */
export const reports = pgTable(
  'reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    reportTemplateId: uuid('report_template_id').references(() => reportTemplates.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    version: varchar('version', { length: 16 }).notNull().default('0.1'),
    status: reportStatusEnum('status').notNull().default('DRAFT'),
    /** Markdown. */
    executiveSummary: text('executive_summary').notNull().default(''),
    sectionsConfig: jsonb('sections_config').$type<SectionsConfig>().notNull(),
    headerFooterConfig: jsonb('header_footer_config').$type<HeaderFooterConfig>().notNull(),
    watermark: text('watermark'),
    distributionNote: text('distribution_note'),
    generatedAt: timestamp('generated_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('reports_assessment_idx').on(t.assessmentId).where(sql`${t.deletedAt} is null`),
  ],
);

/** Inclusion + ordering. Deliberately a table, not an array column on `reports`. */
export const reportFindings = pgTable(
  'report_findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    findingId: uuid('finding_id')
      .notNull()
      .references(() => findings.id, { onDelete: 'cascade' }),
    included: boolean('included').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('report_findings_uq').on(t.reportId, t.findingId),
    index('report_findings_order_idx').on(t.reportId, t.sortOrder),
  ],
);

export const reportsRelations = relations(reports, ({ one, many }) => ({
  assessment: one(assessments, {
    fields: [reports.assessmentId],
    references: [assessments.id],
  }),
  template: one(reportTemplates, {
    fields: [reports.reportTemplateId],
    references: [reportTemplates.id],
  }),
  reportFindings: many(reportFindings),
}));

export const reportFindingsRelations = relations(reportFindings, ({ one }) => ({
  report: one(reports, { fields: [reportFindings.reportId], references: [reports.id] }),
  finding: one(findings, { fields: [reportFindings.findingId], references: [findings.id] }),
}));

export type Report = typeof reports.$inferSelect;
export type NewReport = typeof reports.$inferInsert;
export type ReportTemplate = typeof reportTemplates.$inferSelect;
export type ReportFinding = typeof reportFindings.$inferSelect;
