import { sql, type SQL } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { assessmentTypeEnum, severityEnum } from './enums';
import { timestamps, tsvector } from './shared';
import type { ReferenceLink } from '@/lib/validation/common';
import type { TemplateVariable } from '@/lib/validation/template-variables';

/*
 * The reusable-writeup library. Bodies may contain `{{placeholder}}` tokens, and
 * `variables` records what the author declared about them so the import dialog can prompt
 * with labels instead of bare token names.
 */

export const vulnerabilityTemplates = pgTable(
  'vulnerability_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    assessmentType: assessmentTypeEnum('assessment_type').notNull(),
    cweId: varchar('cwe_id', { length: 16 }),
    defaultSeverity: severityEnum('default_severity').notNull().default('MEDIUM'),
    defaultCvssVector: text('default_cvss_vector'),
    /** Markdown, may contain {{placeholder}} tokens substituted on import. */
    descriptionTemplate: text('description_template').notNull().default(''),
    impactTemplate: text('impact_template').notNull().default(''),
    remediationTemplate: text('remediation_template').notNull().default(''),
    defaultReferences: jsonb('default_references').$type<ReferenceLink[]>().notNull().default([]),
    defaultCustomFields: jsonb('default_custom_fields')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    /**
     * Variables the template author declared, so the import dialog can prompt with
     * labels, types and defaults rather than showing bare `{{token}}` names scraped out
     * of the body text.
     */
    variables: jsonb('variables').$type<TemplateVariable[]>().notNull().default([]),
    /** Set when the template was created from an existing finding. */
    createdFromFindingId: uuid('created_from_finding_id'),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    usageCount: integer('usage_count').notNull().default(0),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,

    searchVector: tsvector('search_vector').generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english',
        coalesce(title, '') || ' ' ||
        coalesce(description_template, '') || ' ' ||
        coalesce(remediation_template, '') || ' ' ||
        coalesce(cwe_id, ''))`,
    ),
  },
  (t) => [
    index('kb_type_idx').on(t.assessmentType).where(sql`${t.deletedAt} is null`),
    index('kb_tags_idx').using('gin', t.tags),
    index('kb_search_idx').using('gin', t.searchVector),
    index('kb_usage_idx').on(t.usageCount.desc()),
  ],
);

export type VulnerabilityTemplate = typeof vulnerabilityTemplates.$inferSelect;
export type NewVulnerabilityTemplate = typeof vulnerabilityTemplates.$inferInsert;
