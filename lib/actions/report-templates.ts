'use server';

import { revalidatePath } from 'next/cache';
import * as service from '@/lib/services/reports';
import { ok, toActionError, type ActionResult } from '@/lib/result';
import type { UpsertReportTemplateInput } from '@/lib/validation/report';

export async function upsertReportTemplateAction(
  input: UpsertReportTemplateInput,
): Promise<ActionResult<{ id: string }>> {
  try {
    const row = await service.upsertReportTemplate(input);
    revalidatePath('/report-templates');
    return ok({ id: row.id });
  } catch (error) {
    return toActionError(error, 'upsertReportTemplate');
  }
}

export async function deleteReportTemplateAction(id: string): Promise<ActionResult<null>> {
  try {
    await service.softDeleteReportTemplate(id);
    revalidatePath('/report-templates');
    return ok(null);
  } catch (error) {
    return toActionError(error, 'deleteReportTemplate');
  }
}
