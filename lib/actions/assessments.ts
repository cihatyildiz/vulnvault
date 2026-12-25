'use server';

import { revalidatePath } from 'next/cache';
import * as service from '@/lib/services/assessments';
import * as projectConfig from '@/lib/services/project-config';
import { ok, toActionError, type ActionResult } from '@/lib/result';
import type { CreateAssessmentInput, ScopeItemInput, UpdateAssessmentInput } from '@/lib/validation/assessment';
import type { AssessmentVariableInput } from '@/lib/validation/template-variables';
import type { SetActivitiesInput } from '@/lib/services/project-config';

export async function createAssessmentAction(
  input: CreateAssessmentInput,
): Promise<ActionResult<{ id: string }>> {
  try {
    const row = await service.createAssessment(input);
    revalidatePath('/');
    return ok({ id: row.id });
  } catch (error) {
    return toActionError(error, 'createAssessment');
  }
}

export async function updateAssessmentAction(
  input: UpdateAssessmentInput,
): Promise<ActionResult<null>> {
  try {
    await service.updateAssessment(input);
    revalidatePath(`/assessments/${input.id}`);
    revalidatePath('/');
    return ok(null);
  } catch (error) {
    return toActionError(error, 'updateAssessment');
  }
}

/** Removes the project from the app. Distinct from archiving, which retains it. */
export async function deleteAssessmentAction(id: string): Promise<ActionResult<null>> {
  try {
    await service.softDeleteAssessment(id);
    revalidatePath('/');
    return ok(null);
  } catch (error) {
    return toActionError(error, 'deleteAssessment');
  }
}

/**
 * Archive: work finished, report delivered, nothing further to record. The project
 * leaves the active list and its findings become read-only; its reports stay exportable.
 */
export async function archiveAssessmentAction(id: string): Promise<ActionResult<null>> {
  try {
    await service.archiveAssessment(id);
    revalidatePath('/');
    revalidatePath(`/assessments/${id}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'archiveAssessment');
  }
}

export async function unarchiveAssessmentAction(id: string): Promise<ActionResult<null>> {
  try {
    await service.unarchiveAssessment(id);
    revalidatePath('/');
    revalidatePath(`/assessments/${id}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'unarchiveAssessment');
  }
}

export async function setActivitiesAction(
  input: SetActivitiesInput,
): Promise<ActionResult<null>> {
  try {
    await projectConfig.setActivities(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'setActivities');
  }
}

export async function addScopeItemAction(input: ScopeItemInput): Promise<ActionResult<null>> {
  try {
    await service.addScopeItem(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'addScopeItem');
  }
}

export async function upsertVariableAction(
  input: AssessmentVariableInput,
): Promise<ActionResult<null>> {
  try {
    await projectConfig.upsertVariable(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'upsertVariable');
  }
}

export async function deleteVariableAction(
  id: string,
  assessmentId: string,
): Promise<ActionResult<null>> {
  try {
    await projectConfig.deleteVariable(id);
    revalidatePath(`/assessments/${assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'deleteVariable');
  }
}
