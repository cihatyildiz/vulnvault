'use server';

import { revalidatePath } from 'next/cache';
import * as service from '@/lib/services/retention';
import { ok, toActionError, type ActionResult } from '@/lib/result';
import type { PurgeAssessmentInput, SetRetentionInput } from '@/lib/validation/retention';

export async function setRetentionAction(input: SetRetentionInput): Promise<ActionResult<null>> {
  try {
    await service.setRetention(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    revalidatePath('/retention');
    revalidatePath('/');
    return ok(null);
  } catch (error) {
    return toActionError(error, 'setRetention');
  }
}

export async function purgePreviewAction(
  assessmentId: string,
): Promise<ActionResult<service.PurgePreview>> {
  try {
    return ok(await service.purgePreview(assessmentId));
  } catch (error) {
    return toActionError(error, 'purgePreview');
  }
}

/** Irreversible. The service re-checks eligibility and the typed title. */
export async function purgeAssessmentAction(
  input: PurgeAssessmentInput,
): Promise<ActionResult<{ purgeId: string }>> {
  try {
    const record = await service.purgeAssessment(input);
    revalidatePath('/');
    revalidatePath('/retention');
    revalidatePath(`/assessments/${input.id}`);
    return ok({ purgeId: record.id });
  } catch (error) {
    return toActionError(error, 'purgeAssessment');
  }
}
