import { and, arrayOverlaps, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { db as defaultDb, type Database } from '@/db/client';
import { findings, vulnerabilityTemplates, type VulnerabilityTemplate } from '@/db/schema';
import { writeAudit } from '@/lib/audit';
import { createFinding, FindingNotFound } from './findings';
import { upsertVariable, variableMap } from './project-config';
import {
  applyPlaceholders,
  extractPlaceholders,
  importTemplateSchema,
  templateFilterSchema,
  templateFromFindingSchema,
  upsertTemplateSchema,
  type ImportTemplateInput,
  type TemplateFilter,
  type TemplateFromFindingInput,
  type UpsertTemplateInput,
} from '@/lib/validation/knowledge-base';
import {
  MissingRequiredVariables,
  resolveVariables,
  type ResolvedVariable,
} from '@/lib/validation/template-variables';
import { findingCustomFieldsSchema } from '@/lib/validation/custom-fields';
import type { Finding } from '@/db/schema';

/*
 * The reusable-writeup library, in both directions: import a template into a finding, or
 * save a finding back as a template.
 *
 * Placeholder resolution has an explicit precedence (explicit value, then project
 * variable, then template default) and preserves whitespace, because a value like
 * `' OR 1=1 -- ` is a legitimate payload whose trailing space matters.
 */

export async function upsertTemplate(
  input: UpsertTemplateInput,
  db: Database = defaultDb,
): Promise<VulnerabilityTemplate> {
  const data = upsertTemplateSchema.parse(input);

  const values = {
    title: data.title,
    assessmentType: data.assessmentType,
    cweId: data.cweId ?? null,
    defaultSeverity: data.defaultSeverity,
    defaultCvssVector: data.defaultCvssVector ?? null,
    descriptionTemplate: data.descriptionTemplate,
    impactTemplate: data.impactTemplate,
    remediationTemplate: data.remediationTemplate,
    defaultReferences: data.defaultReferences,
    defaultCustomFields: data.defaultCustomFields,
    variables: data.variables,
    tags: data.tags,
  };

  return db.transaction(async (tx) => {
    if (data.id) {
      const [row] = await tx
        .update(vulnerabilityTemplates)
        .set(values)
        .where(eq(vulnerabilityTemplates.id, data.id))
        .returning();
      if (!row) throw new TemplateNotFound(data.id);
      await writeAudit(tx, [
        { entityType: 'template', entityId: row.id, action: 'UPDATE', newValue: { title: row.title } },
      ]);
      return row;
    }

    const [row] = await tx.insert(vulnerabilityTemplates).values(values).returning();
    if (!row) throw new Error('Insert returned no template row');
    await writeAudit(tx, [
      { entityType: 'template', entityId: row.id, action: 'CREATE', newValue: { title: row.title } },
    ]);
    return row;
  });
}

export async function listTemplates(
  filter: Partial<TemplateFilter> = {},
  db: Database = defaultDb,
): Promise<{ rows: VulnerabilityTemplate[]; total: number }> {
  const data = templateFilterSchema.parse(filter);

  const conditions: SQL[] = [isNull(vulnerabilityTemplates.deletedAt)];
  if (data.assessmentType) {
    conditions.push(eq(vulnerabilityTemplates.assessmentType, data.assessmentType));
  }
  if (data.assessmentTypes?.length) {
    conditions.push(inArray(vulnerabilityTemplates.assessmentType, data.assessmentTypes));
  }
  if (data.tags?.length) {
    conditions.push(arrayOverlaps(vulnerabilityTemplates.tags, data.tags));
  }
  if (data.search) {
    conditions.push(
      sql`${vulnerabilityTemplates.searchVector} @@ websearch_to_tsquery('english', ${data.search})`,
    );
  }
  const where = and(...conditions);

  const [rows, totals] = await Promise.all([
    db
      .select()
      .from(vulnerabilityTemplates)
      .where(where)
      .orderBy(desc(vulnerabilityTemplates.usageCount), vulnerabilityTemplates.title)
      .limit(data.limit)
      .offset(data.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(vulnerabilityTemplates)
      .where(where),
  ]);

  return { rows, total: totals[0]?.total ?? 0 };
}

export async function getTemplate(
  id: string,
  db: Database = defaultDb,
): Promise<VulnerabilityTemplate | null> {
  const row = await db.query.vulnerabilityTemplates.findFirst({
    where: and(eq(vulnerabilityTemplates.id, id), isNull(vulnerabilityTemplates.deletedAt)),
  });
  return row ?? null;
}

export async function softDeleteTemplate(id: string, db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(vulnerabilityTemplates)
      .set({ deletedAt: new Date() })
      .where(and(eq(vulnerabilityTemplates.id, id), isNull(vulnerabilityTemplates.deletedAt)))
      .returning({ id: vulnerabilityTemplates.id });
    if (!row) throw new TemplateNotFound(id);
    await writeAudit(tx, [{ entityType: 'template', entityId: id, action: 'DELETE' }]);
  });
}

/** Placeholder tokens a template will ask the assessor to fill in on import. */
export function templatePlaceholders(template: VulnerabilityTemplate): string[] {
  return extractPlaceholders(
    template.descriptionTemplate,
    template.impactTemplate,
    template.remediationTemplate,
  );
}

export interface ImportResult {
  finding: Finding;
  /** Tokens left unfilled — the editor highlights these rather than shipping blanks. */
  unresolvedPlaceholders: string[];
  /** Where each variable's value came from, for the "review before insert" step. */
  resolvedVariables: ResolvedVariable[];
  /** Set when this assessment already contains a finding from the same template. */
  duplicateOfFindingRef: string | null;
}

/**
 * Every variable a template needs, merged from its declarations and any bare
 * `{{token}}` found in its bodies, annotated with the value the project would supply.
 * The import dialog renders this so the assessor sees what will be filled in
 * automatically and what still needs typing.
 */
export async function templateVariablePreview(
  templateId: string,
  assessmentId: string,
  db: Database = defaultDb,
): Promise<{ template: VulnerabilityTemplate; variables: ResolvedVariable[]; missingRequired: string[] }> {
  const template = await getTemplate(templateId, db);
  if (!template) throw new TemplateNotFound(templateId);

  const projectVariables = await variableMap(assessmentId, db);
  const { resolved, missingRequired } = resolveVariables(
    template.variables,
    templatePlaceholders(template),
    {},
    projectVariables,
  );
  return { template, variables: resolved, missingRequired };
}

/**
 * Materializes a knowledge-base entry into a real finding. Placeholder values are
 * substituted, usage is counted, and the caller is warned when the same template was
 * already used in this assessment.
 */
export async function importTemplateToFinding(
  input: ImportTemplateInput,
  db: Database = defaultDb,
): Promise<ImportResult> {
  const data = importTemplateSchema.parse(input);

  const template = await getTemplate(data.templateId, db);
  if (!template) throw new TemplateNotFound(data.templateId);

  const existing = await db
    .select({ ref: findings.ref })
    .from(findings)
    .where(
      and(
        eq(findings.assessmentId, data.assessmentId),
        eq(findings.sourceTemplateId, data.templateId),
        isNull(findings.deletedAt),
      ),
    )
    .limit(1);

  /**
   * Values come from explicit dialog input first, then the project's global variables,
   * then the template's own defaults. A required variable with no value anywhere fails
   * loudly rather than substituting an empty string into a sentence.
   */
  const projectVariables = data.useProjectVariables
    ? await variableMap(data.assessmentId, db)
    : {};
  const { values, resolved, missingRequired } = resolveVariables(
    template.variables,
    templatePlaceholders(template),
    data.placeholders,
    projectVariables,
  );
  if (missingRequired.length > 0) {
    throw new MissingRequiredVariables(missingRequired);
  }

  const description = applyPlaceholders(template.descriptionTemplate, values);
  const impact = applyPlaceholders(template.impactTemplate, values);
  const remediation = applyPlaceholders(template.remediationTemplate, values);
  const title = applyPlaceholders(template.title, values);

  // Template defaults are stored as loose JSON, so they are validated here rather than
  // trusted into a finding row.
  const parsedCustom = findingCustomFieldsSchema.safeParse({
    kind: template.assessmentType,
    ...template.defaultCustomFields,
  });

  const finding = await createFinding(
    {
      assessmentId: data.assessmentId,
      type: template.assessmentType,
      title,
      severity: template.defaultSeverity,
      description,
      impact,
      remediation,
      cweId: template.cweId ?? undefined,
      cvssVector: template.defaultCvssVector ?? undefined,
      references: template.defaultReferences,
      customFields: parsedCustom.success ? parsedCustom.data : undefined,
      sourceTemplateId: template.id,
      // A template's default CVSS can imply a different band than its default
      // severity; record that rather than refusing the import.
      severityOverrideReason: 'Imported from knowledge base template default',
    },
    db,
  );

  await db
    .update(vulnerabilityTemplates)
    .set({ usageCount: sql`${vulnerabilityTemplates.usageCount} + 1` })
    .where(eq(vulnerabilityTemplates.id, template.id));

  return {
    finding,
    unresolvedPlaceholders: extractPlaceholders(description, impact, remediation),
    resolvedVariables: resolved,
    duplicateOfFindingRef: existing[0]?.ref ?? null,
  };
}

/**
 * Saves an existing finding back into the knowledge base.
 *
 * The reverse of import, and the way the library actually grows: an assessor writes a
 * finding once, then parameterises the target-specific literals so the next engagement
 * reuses the prose. Replacement runs longest-literal-first so that substituting
 * "https://shop.example/search" does not leave a fragment behind when
 * "https://shop.example" is also being parameterised.
 */
export async function createTemplateFromFinding(
  input: TemplateFromFindingInput,
  db: Database = defaultDb,
): Promise<{ template: VulnerabilityTemplate; replacements: Record<string, number> }> {
  const data = templateFromFindingSchema.parse(input);

  const finding = await db.query.findings.findFirst({
    where: and(eq(findings.id, data.findingId), isNull(findings.deletedAt)),
  });
  if (!finding) throw new FindingNotFound(data.findingId);

  const ordered = [...data.parameterize].sort((a, b) => b.literal.length - a.literal.length);
  const replacements: Record<string, number> = {};

  const parameterise = (body: string): string => {
    let out = body;
    for (const rule of ordered) {
      const parts = out.split(rule.literal);
      const count = parts.length - 1;
      if (count > 0) {
        replacements[rule.variable] = (replacements[rule.variable] ?? 0) + count;
        out = parts.join(`{{${rule.variable}}}`);
      }
    }
    return out;
  };

  const template = await upsertTemplate(
    {
      title: parameterise(data.title ?? finding.title),
      assessmentType: finding.type,
      cweId: finding.cweId ?? undefined,
      defaultSeverity: finding.severity,
      defaultCvssVector: finding.cvssVector ?? undefined,
      descriptionTemplate: parameterise(finding.description),
      impactTemplate: parameterise(finding.impact),
      remediationTemplate: parameterise(finding.remediation),
      defaultReferences: finding.references,
      defaultCustomFields: stripKind(finding.customFields),
      variables: ordered.map((rule) => ({
        name: rule.variable,
        label: rule.label ?? rule.variable,
        type: 'TEXT' as const,
        required: rule.required,
      })),
      tags: data.tags,
    },
    db,
  );

  await db
    .update(vulnerabilityTemplates)
    .set({ createdFromFindingId: finding.id })
    .where(eq(vulnerabilityTemplates.id, template.id));

  if (data.saveLiteralsAsProjectVariables) {
    for (const rule of ordered) {
      await upsertVariable(
        {
          assessmentId: finding.assessmentId,
          name: rule.variable,
          value: rule.literal,
          description: `Captured from ${finding.ref}`,
        },
        db,
      );
    }
  }

  return { template: { ...template, createdFromFindingId: finding.id }, replacements };
}

/** `kind` is derived from the template's assessmentType, so it is not stored twice. */
function stripKind(customFields: Record<string, unknown> | { kind?: unknown }): Record<string, unknown> {
  const entries = Object.entries(customFields as Record<string, unknown>);
  return Object.fromEntries(entries.filter(([key]) => key !== 'kind'));
}

/** Portable knowledge base — the only way to move a curated library between machines. */
export async function exportKnowledgeBase(db: Database = defaultDb) {
  const { rows } = await listTemplates({ limit: 200 }, db);
  return {
    schemaVersion: 1 as const,
    exportedAt: new Date().toISOString(),
    templates: rows.map((row) => ({
      title: row.title,
      assessmentType: row.assessmentType,
      cweId: row.cweId,
      defaultSeverity: row.defaultSeverity,
      defaultCvssVector: row.defaultCvssVector,
      descriptionTemplate: row.descriptionTemplate,
      impactTemplate: row.impactTemplate,
      remediationTemplate: row.remediationTemplate,
      defaultReferences: row.defaultReferences,
      defaultCustomFields: row.defaultCustomFields,
      variables: row.variables,
      tags: row.tags,
    })),
  };
}

export async function importKnowledgeBase(
  payload: unknown,
  db: Database = defaultDb,
): Promise<{ imported: number }> {
  const bundle = payload as { templates?: unknown[] };
  if (!Array.isArray(bundle?.templates)) {
    throw new Error('Bundle is missing a templates array');
  }
  let imported = 0;
  for (const entry of bundle.templates) {
    const parsed = upsertTemplateSchema.safeParse(entry);
    if (!parsed.success) continue;
    await upsertTemplate({ ...parsed.data, id: undefined }, db);
    imported += 1;
  }
  return { imported };
}

export class TemplateNotFound extends Error {
  constructor(readonly id: string) {
    super(`Vulnerability template ${id} not found`);
    this.name = 'TemplateNotFound';
  }
}
