import { z } from 'zod';
import {
  ASSESSMENT_TYPES,
  FINDING_STATUSES,
  RETEST_OUTCOMES,
  SEVERITIES,
} from '@/db/schema/enums';
import { cweId, markdownText, referenceLinks, uuidField } from './common';
import { findingCustomFieldsSchema } from './custom-fields';

const cvssVector = z
  .string()
  .trim()
  .max(300)
  .regex(/^CVSS:(3\.1|4\.0)\//, 'Must start with CVSS:3.1/ or CVSS:4.0/');

export const createFindingSchema = z.object({
  assessmentId: uuidField,
  /** Defaults to the parent assessment's type in the action layer when omitted. */
  type: z.enum(ASSESSMENT_TYPES).optional(),
  title: z.string().trim().min(1).max(500),
  severity: z.enum(SEVERITIES).default('MEDIUM'),
  status: z.enum(FINDING_STATUSES).default('DRAFT'),
  owner: z.string().trim().max(200).optional(),
  description: markdownText.default(''),
  impact: markdownText.default(''),
  remediation: markdownText.default(''),
  cweId: cweId.optional(),
  cvssVector: cvssVector.optional(),
  severityOverrideReason: z.string().trim().max(2000).optional(),
  references: referenceLinks.default([]),
  customFields: findingCustomFieldsSchema.optional(),
  sourceTemplateId: uuidField.optional(),
  /** Placeholder values applied when importing from the knowledge base. */
  scopeItemIds: z.array(uuidField).max(200).default([]),
});

export const updateFindingSchema = z.object({
  id: uuidField,
  /**
   * Re-typing a finding. Allowed so that an activity can be dropped from a project's
   * scope without deleting the findings recorded under it — previously the only route.
   * The new type must be in scope, and attributes that the new shape does not have are
   * lost, so the UI confirms first.
   */
  type: z.enum(ASSESSMENT_TYPES).optional(),
  title: z.string().trim().min(1).max(500).optional(),
  severity: z.enum(SEVERITIES).optional(),
  status: z.enum(FINDING_STATUSES).optional(),
  owner: z.string().trim().max(200).nullish(),
  description: markdownText.optional(),
  impact: markdownText.optional(),
  remediation: markdownText.optional(),
  cweId: cweId.nullish(),
  cvssVector: cvssVector.nullish(),
  severityOverrideReason: z.string().trim().max(2000).nullish(),
  references: referenceLinks.optional(),
  customFields: findingCustomFieldsSchema.optional(),
  sortOrder: z.number().int().min(0).max(1_000_000).optional(),
  discoveredAt: z.coerce.date().nullish(),
  remediatedAt: z.coerce.date().nullish(),
  scopeItemIds: z.array(uuidField).max(200).optional(),
});

export const retestFindingSchema = z.object({
  id: uuidField,
  retestOutcome: z.enum(RETEST_OUTCOMES),
  retestAt: z.coerce.date().nullish(),
  retestNotes: markdownText.nullish(),
  /** FIXED usually implies REMEDIATED; the caller decides explicitly. */
  status: z.enum(FINDING_STATUSES).optional(),
});

export const findingFilterSchema = z.object({
  assessmentId: uuidField,
  severities: z.array(z.enum(SEVERITIES)).optional(),
  statuses: z.array(z.enum(FINDING_STATUSES)).optional(),
  search: z.string().trim().max(200).optional(),
  /**
   * The retest queue: the client has reported the finding fixed (REMEDIATED) but it has
   * not been verified yet. This is the work an assessor picks up after delivery.
   */
  awaitingRetest: z.boolean().optional(),
  /** Lists the soft-deleted findings instead of the live ones, for the restore view. */
  deleted: z.boolean().default(false),
  sort: z.enum(['SEVERITY', 'REF', 'MANUAL', 'UPDATED']).default('SEVERITY'),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
});

export const reorderFindingsSchema = z.object({
  assessmentId: uuidField,
  order: z.array(uuidField).min(1).max(2000),
});

export type CreateFindingInput = z.input<typeof createFindingSchema>;
export type UpdateFindingInput = z.input<typeof updateFindingSchema>;
export type RetestFindingInput = z.input<typeof retestFindingSchema>;
export type FindingFilter = z.infer<typeof findingFilterSchema>;
