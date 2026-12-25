import { z } from 'zod';
import { UserFacingError } from '@/lib/errors';

/** Token names are constrained so a declared variable always matches `{{name}}`. */
export const VARIABLE_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_.-]{0,59}$/;

export const variableName = z
  .string()
  .trim()
  .regex(VARIABLE_NAME_PATTERN, 'Start with a letter; letters, digits, _ . - only');

export const templateVariableSchema = z.object({
  name: variableName,
  /** Shown in the import dialog; falls back to the name when absent. */
  label: z.string().trim().max(120).optional(),
  description: z.string().trim().max(500).optional(),
  type: z.enum(['TEXT', 'LONG_TEXT', 'URL', 'NUMBER', 'DATE']).default('TEXT'),
  required: z.boolean().default(false),
  defaultValue: z.string().max(2000).optional(),
});

export const templateVariablesSchema = z
  .array(templateVariableSchema)
  .max(40)
  .refine(
    (vars) => new Set(vars.map((v) => v.name)).size === vars.length,
    'Variable names must be unique',
  );

export type TemplateVariable = z.infer<typeof templateVariableSchema>;

export const assessmentVariableSchema = z.object({
  assessmentId: z.uuid(),
  name: variableName,
  value: z.string().max(2000).default(''),
  description: z.string().trim().max(500).optional(),
});

export type AssessmentVariableInput = z.input<typeof assessmentVariableSchema>;

export interface ResolvedVariable {
  name: string;
  value: string;
  source: 'EXPLICIT' | 'PROJECT' | 'TEMPLATE_DEFAULT' | 'UNRESOLVED';
}

/**
 * Resolves a template's variables for an import.
 *
 * Precedence is explicit input > project global > template default. A required variable
 * with no value anywhere is reported as UNRESOLVED rather than silently substituted with
 * an empty string, which would produce sentences like "The parameter  is vulnerable".
 */
export function resolveVariables(
  declared: TemplateVariable[],
  discoveredTokens: string[],
  explicit: Record<string, string>,
  projectVariables: Record<string, string>,
): { values: Record<string, string>; resolved: ResolvedVariable[]; missingRequired: string[] } {
  // Tokens present in the body but never declared still need resolving, so the two
  // sources are merged rather than trusting the declaration alone.
  const names = new Set<string>([...declared.map((v) => v.name), ...discoveredTokens]);
  const declaredByName = new Map(declared.map((v) => [v.name, v]));

  const values: Record<string, string> = {};
  const resolved: ResolvedVariable[] = [];
  const missingRequired: string[] = [];

  /**
   * Trimming decides *whether* a value was supplied; the value itself is kept verbatim.
   * Payload variables carry significant whitespace — `' OR 1=1 -- ` needs its trailing
   * space to be a valid MySQL comment, and trimming it would silently break the PoC.
   */
  const supplied = (value: string | undefined): string | undefined =>
    value !== undefined && value.trim() !== '' ? value : undefined;

  for (const name of names) {
    const declaration = declaredByName.get(name);
    const explicitValue = supplied(explicit[name]);
    const projectValue = supplied(projectVariables[name]);
    const defaultValue = supplied(declaration?.defaultValue);

    let value: string | undefined;
    let source: ResolvedVariable['source'] = 'UNRESOLVED';

    if (explicitValue !== undefined) {
      value = explicitValue;
      source = 'EXPLICIT';
    } else if (projectValue !== undefined) {
      value = projectValue;
      source = 'PROJECT';
    } else if (defaultValue !== undefined) {
      value = defaultValue;
      source = 'TEMPLATE_DEFAULT';
    }

    if (value !== undefined) values[name] = value;
    resolved.push({ name, value: value ?? '', source });
    if (declaration?.required && value === undefined) missingRequired.push(name);
  }

  return { values, resolved, missingRequired };
}

export class MissingRequiredVariables extends UserFacingError {
  constructor(readonly names: string[]) {
    super(`Template requires values for: ${names.join(', ')}`);
    this.name = 'MissingRequiredVariables';
  }
}
