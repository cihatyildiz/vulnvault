import { z } from 'zod';
import { ASSESSMENT_STATUSES, ASSESSMENT_TYPES } from '@/db/schema/enums';
import { isoDate, markdownText, uuidField } from './common';
import { clientContactsSchema } from './contacts';

export const createAssessmentSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    clientOrProjectName: z.string().trim().min(1).max(300),
    /**
     * The scope selected at creation. A security review is commonly several activities
     * at once, so this is a set; `type` below is the default for new findings.
     */
    activityTypes: z.array(z.enum(ASSESSMENT_TYPES)).min(1).max(ASSESSMENT_TYPES.length).optional(),
    type: z.enum(ASSESSMENT_TYPES),
    status: z.enum(ASSESSMENT_STATUSES).default('DRAFT'),
    leadAssessor: z.string().trim().min(1).max(200),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    methodologySummary: markdownText.optional(),
    scopeSummary: markdownText.optional(),
    clientContacts: clientContactsSchema.default([]),
    /** Uppercased so minted refs are consistent regardless of typing. */
    findingRefPrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,8}$/, 'Letters and digits only, up to 8 characters')
      .default('F'),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'endDate cannot be before startDate',
    path: ['endDate'],
  })
  .refine((v) => !v.activityTypes || v.activityTypes.includes(v.type), {
    message: 'The primary type must be one of the selected activities',
    path: ['type'],
  });

export const updateAssessmentSchema = z.object({
  id: uuidField,
  title: z.string().trim().min(1).max(300).optional(),
  clientOrProjectName: z.string().trim().min(1).max(300).optional(),
  status: z.enum(ASSESSMENT_STATUSES).optional(),
  leadAssessor: z.string().trim().min(1).max(200).optional(),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
  methodologySummary: markdownText.nullish(),
  scopeSummary: markdownText.nullish(),
  clientContacts: clientContactsSchema.optional(),
});

export const scopeItemSchema = z.object({
  assessmentId: uuidField,
  asset: z.string().trim().min(1).max(500),
  kind: z.string().trim().max(100).optional(),
  inScope: z.boolean().default(true),
  notes: z.string().trim().max(2000).optional(),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
});

export type CreateAssessmentInput = z.input<typeof createAssessmentSchema>;
export type UpdateAssessmentInput = z.input<typeof updateAssessmentSchema>;
export type ScopeItemInput = z.input<typeof scopeItemSchema>;
