import { z } from 'zod';
import { isoDate, uuidField } from './common';

export const setRetentionSchema = z.object({
  assessmentId: uuidField,
  /** null clears the obligation. */
  retentionUntil: isoDate.nullable(),
  retentionNote: z.string().trim().max(500).nullable().default(null),
});

/**
 * Purge is irreversible, so the request carries the project title typed back by the
 * assessor and the reason the data is being deleted. Both are checked server-side; the
 * dialog's own guard is a convenience, not the control.
 */
export const purgeAssessmentSchema = z.object({
  id: uuidField,
  confirmTitle: z.string().trim().min(1).max(300),
  reason: z.string().trim().min(3, 'State the clause or reason for the deletion').max(1000),
});

export type SetRetentionInput = z.input<typeof setRetentionSchema>;
export type PurgeAssessmentInput = z.input<typeof purgeAssessmentSchema>;

/*
 * Pure date logic lives here rather than in the service so client components (the
 * retention panel) can classify a date without pulling the database client into the
 * browser bundle.
 */

export type RetentionState = 'NONE' | 'SCHEDULED' | 'DUE_SOON' | 'OVERDUE';

/** Days before the retention date at which the dashboard starts flagging the project. */
export const DUE_SOON_DAYS = 30;

const DAY_MS = 86_400_000;

export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Whole days from `fromIso` to `toIso`; negative once the date has passed. */
export function daysUntil(toIso: string, fromIso = todayIso()): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS,
  );
}

export function retentionState(retentionUntil: string | null, today = todayIso()): RetentionState {
  if (!retentionUntil) return 'NONE';
  const days = daysUntil(retentionUntil, today);
  if (days < 0) return 'OVERDUE';
  if (days <= DUE_SOON_DAYS) return 'DUE_SOON';
  return 'SCHEDULED';
}
