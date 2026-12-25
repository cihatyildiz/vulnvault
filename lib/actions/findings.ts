'use server';

import { revalidatePath } from 'next/cache';
import * as service from '@/lib/services/findings';
import { ok, toActionError, type ActionResult } from '@/lib/result';
import type {
  CreateFindingInput,
  RetestFindingInput,
  UpdateFindingInput,
} from '@/lib/validation/finding';

export async function createFindingAction(
  input: CreateFindingInput,
): Promise<ActionResult<{ id: string; ref: string }>> {
  try {
    const row = await service.createFinding(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    return ok({ id: row.id, ref: row.ref });
  } catch (error) {
    return toActionError(error, 'createFinding');
  }
}

/**
 * Called by the editor's debounced autosave, so it returns the persisted severity
 * fields — the UI shows the CVSS-derived band next to the assessor's choice and needs
 * the server's answer rather than guessing.
 */
export async function updateFindingAction(input: UpdateFindingInput): Promise<
  ActionResult<{
    severity: string;
    severityRank: number;
    cvssScore: string | null;
    severityOverridden: boolean;
    updatedAt: string;
  }>
> {
  try {
    const row = await service.updateFinding(input);
    revalidatePath(`/assessments/${row.assessmentId}`);
    return ok({
      severity: row.severity,
      severityRank: row.severityRank,
      cvssScore: row.cvssScore,
      severityOverridden: row.severityOverridden,
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (error) {
    return toActionError(error, 'updateFinding');
  }
}

export async function retestFindingAction(
  input: RetestFindingInput,
): Promise<ActionResult<null>> {
  try {
    const row = await service.retestFinding(input);
    revalidatePath(`/assessments/${row.assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'retestFinding');
  }
}

export async function deleteFindingAction(
  id: string,
  assessmentId: string,
): Promise<ActionResult<null>> {
  try {
    await service.softDeleteFinding(id);
    revalidatePath(`/assessments/${assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'deleteFinding');
  }
}

export async function restoreFindingAction(
  id: string,
  assessmentId: string,
): Promise<ActionResult<null>> {
  try {
    await service.restoreFinding(id);
    revalidatePath(`/assessments/${assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'restoreFinding');
  }
}

export async function reorderFindingsAction(
  assessmentId: string,
  order: string[],
): Promise<ActionResult<null>> {
  try {
    await service.reorderFindings({ assessmentId, order });
    revalidatePath(`/assessments/${assessmentId}`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'reorderFindings');
  }
}
