import { z } from 'zod';
import { ASSESSMENT_TYPES, REPORT_STATUSES } from '@/db/schema/enums';
import { markdownText, uuidField } from './common';
import { headerFooterConfigSchema, sectionsConfigSchema } from './report-config';

export const upsertReportTemplateSchema = z.object({
  id: uuidField.optional(),
  name: z.string().trim().min(1).max(200),
  assessmentType: z.enum(ASSESSMENT_TYPES).nullish(),
  sectionsConfig: sectionsConfigSchema,
  headerFooterConfig: headerFooterConfigSchema,
  isDefault: z.boolean().default(false),
});

export const createReportSchema = z.object({
  assessmentId: uuidField,
  reportTemplateId: uuidField.optional(),
  title: z.string().trim().min(1).max(300),
  version: z
    .string()
    .trim()
    .max(16)
    .regex(/^[0-9]+\.[0-9]+$/, 'Use a numeric version such as 1.0')
    .default('0.1'),
  watermark: z.string().trim().max(120).nullish(),
  /** Include every non-deleted finding at creation time. */
  includeAllFindings: z.boolean().default(true),
});

export const updateReportSchema = z.object({
  id: uuidField,
  title: z.string().trim().min(1).max(300).optional(),
  version: z
    .string()
    .trim()
    .max(16)
    .regex(/^[0-9]+\.[0-9]+$/)
    .optional(),
  status: z.enum(REPORT_STATUSES).optional(),
  executiveSummary: markdownText.optional(),
  sectionsConfig: sectionsConfigSchema.optional(),
  headerFooterConfig: headerFooterConfigSchema.optional(),
  watermark: z.string().trim().max(120).nullish(),
  distributionNote: z.string().trim().max(2000).nullish(),
});

export const setReportFindingsSchema = z.object({
  reportId: uuidField,
  entries: z
    .array(
      z.object({
        findingId: uuidField,
        included: z.boolean(),
        sortOrder: z.number().int().min(0).max(1_000_000),
      }),
    )
    .max(2000),
});

export const exportFormatSchema = z.enum(['PDF', 'MD', 'DOCX']);

export type CreateReportInput = z.input<typeof createReportSchema>;
export type UpdateReportInput = z.input<typeof updateReportSchema>;
export type UpsertReportTemplateInput = z.input<typeof upsertReportTemplateSchema>;
export type ExportFormat = z.infer<typeof exportFormatSchema>;
