'use server';

import { revalidatePath } from 'next/cache';
import * as service from '@/lib/services/reports';
import { ok, toActionError, type ActionResult } from '@/lib/result';
import type { CreateReportInput, UpdateReportInput } from '@/lib/validation/report';

export async function createReportAction(
  input: CreateReportInput,
): Promise<ActionResult<{ id: string }>> {
  try {
    const row = await service.createReport(input);
    revalidatePath(`/assessments/${input.assessmentId}`);
    return ok({ id: row.id });
  } catch (error) {
    return toActionError(error, 'createReport');
  }
}

export async function updateReportAction(input: UpdateReportInput): Promise<ActionResult<null>> {
  try {
    const row = await service.updateReport(input);
    revalidatePath(`/assessments/${row.assessmentId}/reports/${row.id}`);
    revalidatePath(`/reports/${row.id}/preview`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'updateReport');
  }
}

export async function setReportFindingsAction(
  reportId: string,
  assessmentId: string,
  entries: { findingId: string; included: boolean; sortOrder: number }[],
): Promise<ActionResult<null>> {
  try {
    await service.setReportFindings({ reportId, entries });
    revalidatePath(`/assessments/${assessmentId}/reports/${reportId}`);
    revalidatePath(`/reports/${reportId}/preview`);
    return ok(null);
  } catch (error) {
    return toActionError(error, 'setReportFindings');
  }
}
