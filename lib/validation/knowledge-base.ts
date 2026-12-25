import { z } from 'zod';
import { ASSESSMENT_TYPES, SEVERITIES } from '@/db/schema/enums';
import { cweId, markdownText, referenceLinks, uuidField } from './common';
import { templateVariablesSchema, variableName } from './template-variables';

export const upsertTemplateSchema = z.object({
  id: uuidField.optional(),
  title: z.string().trim().min(1).max(300),
  /** Declared variables, so the import dialog can prompt with labels and defaults. */
  variables: templateVariablesSchema.default([]),
  assessmentType: z.enum(ASSESSMENT_TYPES),
  cweId: cweId.nullish(),
  defaultSeverity: z.enum(SEVERITIES).default('MEDIUM'),
  defaultCvssVector: z.string().trim().max(300).nullish(),
  descriptionTemplate: markdownText.default(''),
  impactTemplate: markdownText.default(''),
  remediationTemplate: markdownText.default(''),
  defaultReferences: referenceLinks.default([]),
  defaultCustomFields: z.record(z.string(), z.unknown()).default({}),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
});

export const templateFilterSchema = z.object({
  assessmentType: z.enum(ASSESSMENT_TYPES).optional(),
  /**
   * Restrict to several activities at once — used to show only templates matching a
   * project's selected scope, which is a set rather than one value.
   */
  assessmentTypes: z.array(z.enum(ASSESSMENT_TYPES)).min(1).optional(),
  tags: z.array(z.string()).optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).default(0),
});

/**
 * Import a knowledge-base entry into a finding. `placeholders` fills the {{token}}
 * slots in the template bodies; unfilled tokens are intentionally left verbatim so the
 * editor can highlight them rather than silently shipping an empty sentence.
 */
export const importTemplateSchema = z.object({
  templateId: uuidField,
  assessmentId: uuidField,
  /** Explicit values entered in the import dialog; highest precedence. */
  placeholders: z.record(z.string(), z.string().max(2000)).default({}),
  /**
   * Project-level variables normally fill the rest. Set false to require every value
   * explicitly (used when importing into a different project than the one the values
   * were captured in).
   */
  useProjectVariables: z.boolean().default(true),
});

/**
 * Turn an existing finding into a reusable template. `parameterize` replaces literal
 * strings from the finding with `{{variable}}` tokens, which is what makes the saved
 * template reusable instead of a frozen copy of one target's writeup.
 */
export const templateFromFindingSchema = z.object({
  findingId: uuidField,
  title: z.string().trim().min(1).max(300).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  parameterize: z
    .array(
      z.object({
        /** Literal text as it appears in the finding, e.g. "https://shop.example". */
        literal: z.string().min(1).max(2000),
        variable: variableName,
        label: z.string().trim().max(120).optional(),
        required: z.boolean().default(true),
      }),
    )
    .max(40)
    .default([]),
  /** Also record the substituted literals as project variables for reuse. */
  saveLiteralsAsProjectVariables: z.boolean().default(false),
});

export type TemplateFromFindingInput = z.input<typeof templateFromFindingSchema>;

export const PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]{1,60})\s*\}\}/g;

/** Distinct placeholder tokens across every template body, in first-seen order. */
export function extractPlaceholders(...bodies: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const body of bodies) {
    if (!body) continue;
    for (const match of body.matchAll(PLACEHOLDER_PATTERN)) {
      const token = match[1];
      if (token) seen.add(token);
    }
  }
  return [...seen];
}

/**
 * Substitutes known placeholders. Replacement values are inserted literally and are
 * never re-scanned, so a value containing `{{other}}` cannot trigger another expansion.
 */
export function applyPlaceholders(
  body: string,
  values: Record<string, string>,
): string {
  return body.replace(PLACEHOLDER_PATTERN, (whole, token: string) => {
    const replacement = values[token];
    return replacement === undefined || replacement === '' ? whole : replacement;
  });
}

export type UpsertTemplateInput = z.input<typeof upsertTemplateSchema>;
export type TemplateFilter = z.infer<typeof templateFilterSchema>;
export type ImportTemplateInput = z.input<typeof importTemplateSchema>;
