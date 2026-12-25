'use server';

import { revalidatePath } from 'next/cache';
import * as service from '@/lib/services/knowledge-base';
import { activityTypes } from '@/lib/services/project-config';
import { ok, toActionError, type ActionResult } from '@/lib/result';
import type {
  ImportTemplateInput,
  TemplateFromFindingInput,
  UpsertTemplateInput,
} from '@/lib/validation/knowledge-base';
import type { ResolvedVariable } from '@/lib/validation/template-variables';
import type { AssessmentType, Severity } from '@/db/schema/enums';

/** The list row the import dialog renders — the columns it needs and nothing else. */
export interface TemplateOption {
  id: string;
  title: string;
  assessmentType: AssessmentType;
  defaultSeverity: Severity;
  cweId: string | null;
  tags: string[];
  usageCount: number;
}

/**
 * Templates for the activities this project selected, filtered in SQL. Fetched when the
 * import dialog opens rather than with the workspace page, which most visits never need.
 */
export async function listScopeTemplatesAction(
  assessmentId: string,
): Promise<ActionResult<TemplateOption[]>> {
  try {
    const scope = await activityTypes(assessmentId);
    const { rows } = await service.listTemplates({ assessmentTypes: scope, limit: 200 });
    return ok(
      rows.map((template) => ({
        id: template.id,
        title: template.title,
        assessmentType: template.assessmentType,
        defaultSeverity: template.defaultSeverity,
        cweId: template.cweId,
        tags: template.tags,
        usageCount: template.usageCount,
      })),
    );
  } catch (error) {
    return toActionError(error, 'listScopeTemplates');
  }
}

export async function upsertTemplateAction(
  input: UpsertTemplateInput,
): Promise<ActionResult<{ id: string }>> {
  try {
    const row = await service.upsertTemplate(input);
    revalidatePath('/knowledge-base');
    return ok({ id: row.id });
  } catch (error) {
    return toActionError(error, 'upsertTemplate');
  }
}

export async function deleteTemplateAction(id: string): Promise<ActionResult<null>> {
  try {
    await service.softDeleteTemplate(id);
    revalidatePath('/knowledge-base');
    return ok(null);
  } catch (error) {
    return toActionError(error, 'deleteTemplate');
  }
}

/** Drives the "review before insert" step of the import dialog. */
export async function templateVariablePreviewAction(
  templateId: string,
  assessmentId: string,
): Promise<
  ActionResult<{
    variables: ResolvedVariable[];
    missingRequired: string[];
    declared: { name: string; label?: string; description?: string; required: boolean }[];
  }>
> {
  try {
    const preview = await service.templateVariablePreview(templateId, assessmentId);
    return ok({
      variables: preview.variables,
      missingRequired: preview.missingRequired,
      declared: preview.template.variables.map((variable) => ({
        name: variable.name,
        label: variable.label,
        description: variable.description,
        required: variable.required,
      })),
    });
  } catch (error) {
    return toActionError(error, 'templateVariablePreview');
  }
}

export async function importTemplateAction(input: ImportTemplateInput): Promise<
  ActionResult<{
    findingId: string;
    ref: string;
    unresolvedPlaceholders: string[];
    duplicateOfFindingRef: string | null;
  }>
> {
  try {
    const result = await service.importTemplateToFinding(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    return ok({
      findingId: result.finding.id,
      ref: result.finding.ref,
      unresolvedPlaceholders: result.unresolvedPlaceholders,
      duplicateOfFindingRef: result.duplicateOfFindingRef,
    });
  } catch (error) {
    return toActionError(error, 'importTemplate');
  }
}

export async function saveFindingAsTemplateAction(
  input: TemplateFromFindingInput,
): Promise<ActionResult<{ templateId: string; replacements: Record<string, number> }>> {
  try {
    const result = await service.createTemplateFromFinding(input);
    revalidatePath('/knowledge-base');
    return ok({ templateId: result.template.id, replacements: result.replacements });
  } catch (error) {
    return toActionError(error, 'saveFindingAsTemplate');
  }
}
