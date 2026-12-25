import { humanize } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { FindingStatus, Severity } from '@/db/schema/enums';

/**
 * Fixed colours per severity rather than theme tokens: an assessor reads these at a
 * glance, and the same colours are used in the printed report so screen and paper agree.
 */
const SEVERITY_CLASS: Record<Severity, string> = {
  CRITICAL: 'bg-red-950 text-red-50 border-red-950',
  HIGH: 'bg-red-100 text-red-900 border-red-300',
  MEDIUM: 'bg-orange-100 text-orange-900 border-orange-300',
  LOW: 'bg-blue-100 text-blue-900 border-blue-300',
  INFORMATIONAL: 'bg-neutral-100 text-neutral-700 border-neutral-300',
};

const SEVERITY_SHORT: Record<Severity, string> = {
  CRITICAL: 'CRIT',
  HIGH: 'HIGH',
  MEDIUM: 'MED',
  LOW: 'LOW',
  INFORMATIONAL: 'INFO',
};

export function SeverityBadge({
  severity,
  short,
  className,
}: {
  severity: Severity;
  short?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide',
        SEVERITY_CLASS[severity],
        className,
      )}
    >
      {short ? SEVERITY_SHORT[severity] : severity}
    </span>
  );
}

const STATUS_CLASS: Record<FindingStatus, string> = {
  DRAFT: 'bg-neutral-100 text-neutral-600 border-neutral-300',
  CONFIRMED: 'bg-amber-50 text-amber-900 border-amber-300',
  REMEDIATED: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  ACCEPTED_RISK: 'bg-violet-50 text-violet-900 border-violet-300',
  FALSE_POSITIVE: 'bg-neutral-50 text-neutral-500 border-neutral-200 line-through',
};

export function StatusBadge({ status, className }: { status: FindingStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-medium',
        STATUS_CLASS[status],
        className,
      )}
    >
      {humanize(status)}
    </span>
  );
}
