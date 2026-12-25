import type { AssessmentStatus } from '@/db/schema/enums';

/**
 * Presentation metadata for the project lifecycle. The order here is the order shown on
 * the dashboard, so a reader scans a portfolio in workflow order rather than
 * alphabetically.
 */
export const STATUS_ORDER: readonly AssessmentStatus[] = [
  'DRAFT',
  'IN_PROGRESS',
  'REPORTING',
  'DELIVERED',
  'RETEST',
  'COMPLETED',
  'ARCHIVED',
];

export const STATUS_LABELS: Record<AssessmentStatus, string> = {
  DRAFT: 'Scoping',
  IN_PROGRESS: 'Testing',
  REPORTING: 'Reporting',
  DELIVERED: 'Delivered — awaiting fixes',
  RETEST: 'Retesting',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
};

/** One line explaining what the assessor is actually doing in each state. */
export const STATUS_HINTS: Record<AssessmentStatus, string> = {
  DRAFT: 'Scope agreed, testing not started.',
  IN_PROGRESS: 'Actively testing and recording findings.',
  REPORTING: 'Testing finished; the report is being written.',
  DELIVERED: 'Report delivered. Waiting on the client to remediate.',
  RETEST: 'Verifying fixes the client has reported.',
  COMPLETED: 'Retesting finished and the engagement is closed out.',
  ARCHIVED: 'Closed. Read-only; reports remain exportable.',
};

export const STATUS_CLASSES: Record<AssessmentStatus, string> = {
  DRAFT: 'bg-neutral-100 text-neutral-700 border-neutral-300',
  IN_PROGRESS: 'bg-blue-50 text-blue-900 border-blue-300',
  REPORTING: 'bg-violet-50 text-violet-900 border-violet-300',
  DELIVERED: 'bg-amber-50 text-amber-900 border-amber-300',
  RETEST: 'bg-cyan-50 text-cyan-900 border-cyan-300',
  COMPLETED: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  ARCHIVED: 'bg-neutral-100 text-neutral-600 border-neutral-300',
};

/** Statuses that appear on the active board — everything except the terminal one. */
export const ACTIVE_STATUSES: readonly AssessmentStatus[] = STATUS_ORDER.filter(
  (status) => status !== 'ARCHIVED',
);
