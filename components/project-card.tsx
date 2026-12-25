import Link from 'next/link';
import { CalendarDays, FileText, RotateCcw } from 'lucide-react';
import { RetentionBadge } from '@/components/retention/retention-badge';
import { formatIsoDate } from '@/lib/format';
import { retentionState } from '@/lib/validation/retention';
import { cn } from '@/lib/utils';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import { STATUS_CLASSES, STATUS_LABELS } from '@/lib/validation/project-status';
import type { ProjectCard as ProjectCardData } from '@/lib/services/assessments';
import type { Severity } from '@/db/schema/enums';

/** Same palette as the severity badges, so screen and printed report agree. */
const SEVERITY_PILL: Record<Severity, string> = {
  CRITICAL: 'bg-red-950 text-red-50',
  HIGH: 'bg-red-100 text-red-900',
  MEDIUM: 'bg-orange-100 text-orange-900',
  LOW: 'bg-blue-100 text-blue-900',
  INFORMATIONAL: 'bg-neutral-100 text-neutral-700',
};

const SEVERITY_SHORT: Record<Severity, string> = {
  CRITICAL: 'CRIT',
  HIGH: 'HIGH',
  MEDIUM: 'MED',
  LOW: 'LOW',
  INFORMATIONAL: 'INFO',
};

const DAY_MS = 86_400_000;

/** Whole days from today to an ISO date, negative when the date has passed. */
function daysUntil(isoDate: string): number {
  const target = new Date(`${isoDate}T00:00:00Z`).getTime();
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').getTime();
  return Math.round((target - today) / DAY_MS);
}

/**
 * A project at a glance: what was found, where it is in the workflow, and whether it is
 * running late. This replaced a portfolio-wide severity roll-up, which averaged away the
 * only thing that matters — which *particular* project needs attention.
 */
export function ProjectCard({ card }: { card: ProjectCardData }) {
  const { assessment, activities, stats, latestReport } = card;

  const closed = assessment.status === 'COMPLETED' || Boolean(assessment.archivedAt);
  const remaining = assessment.endDate ? daysUntil(assessment.endDate) : null;
  const overdue = remaining !== null && remaining < 0 && !closed;
  const dueSoon = remaining !== null && remaining >= 0 && remaining <= 7 && !closed;

  return (
    <Link
      href={`/assessments/${assessment.id}`}
      // Lets the e2e suite pick a project that has a report without depending on order.
      data-has-report={latestReport ? 'true' : undefined}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary',
        overdue && 'border-red-300',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-medium leading-tight" title={assessment.title}>
            {assessment.title}
          </h2>
          <p className="truncate text-sm text-muted-foreground">
            {assessment.clientOrProjectName} · {assessment.leadAssessor}
          </p>
        </div>
        <span
          className={cn(
            'shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium',
            STATUS_CLASSES[assessment.status],
          )}
        >
          {STATUS_LABELS[assessment.status]}
        </span>
      </div>

      {/* Severity strip: zero counts stay in place so the columns line up card to card. */}
      <div className="flex flex-wrap gap-1.5">
        {stats.severityCounts.map((row) => (
          <span
            key={row.severity}
            title={`${row.count} ${row.severity.toLowerCase()}`}
            className={cn(
              'flex min-w-[3.4rem] items-baseline justify-between gap-1.5 rounded px-2 py-1 text-[10px] font-semibold tabular-nums',
              row.count === 0 ? 'bg-neutral-100 text-neutral-600' : SEVERITY_PILL[row.severity],
            )}
          >
            <span>{SEVERITY_SHORT[row.severity]}</span>
            <span className="text-xs">{row.count}</span>
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          <strong className="text-foreground">{stats.total}</strong>{' '}
          finding{stats.total === 1 ? '' : 's'}
        </span>
        <span>
          <strong className="text-foreground">{stats.open}</strong> open
        </span>
        <span>{stats.resolved} resolved</span>
        {stats.awaitingRetest > 0 && (
          <span className="flex items-center gap-1 rounded border border-cyan-300 bg-cyan-50 px-1.5 py-0.5 text-cyan-900">
            <RotateCcw className="size-3" />
            {stats.awaitingRetest} to retest
          </span>
        )}
      </div>

      {activities.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {activities.slice(0, 3).map((type, index) => (
            <span
              key={type}
              className={cn(
                'rounded border px-1.5 py-0.5 text-[10px]',
                index === 0 ? 'border-primary bg-accent' : 'text-muted-foreground',
              )}
            >
              {ASSESSMENT_TYPE_LABELS[type]}
            </span>
          ))}
          {activities.length > 3 && (
            <span
              className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground"
              title={activities.slice(3).map((type) => ASSESSMENT_TYPE_LABELS[type]).join(', ')}
            >
              +{activities.length - 3} more
            </span>
          )}
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 text-xs">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <CalendarDays className="size-3.5" />
          {assessment.startDate ? formatIsoDate(assessment.startDate) : 'No start date'}
          {assessment.endDate ? ` → ${formatIsoDate(assessment.endDate)}` : ''}
        </span>

        <RetentionBadge
          state={retentionState(assessment.retentionUntil)}
          retentionUntil={assessment.retentionUntil}
        />

        {overdue && (
          <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-900">
            {Math.abs(remaining)} day{Math.abs(remaining) === 1 ? '' : 's'} overdue
          </span>
        )}
        {dueSoon && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
            {remaining === 0 ? 'Due today' : `Due in ${remaining} day${remaining === 1 ? '' : 's'}`}
          </span>
        )}
        {assessment.archivedAt && (
          <span className="text-muted-foreground">
            Archived {assessment.archivedAt.toISOString().slice(0, 10)}
          </span>
        )}

        {latestReport && (
          <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
            <FileText className="size-3.5" />v{latestReport.version} {latestReport.status}
          </span>
        )}
      </div>
    </Link>
  );
}
