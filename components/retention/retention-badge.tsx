import { formatIsoDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { RetentionState } from '@/lib/validation/retention';

const CLASSES: Record<Exclude<RetentionState, 'NONE'>, string> = {
  OVERDUE: 'border-red-300 bg-red-100 text-red-900',
  DUE_SOON: 'border-amber-300 bg-amber-100 text-amber-900',
  SCHEDULED: 'border-input text-muted-foreground',
};

/** Renders nothing when no date is set — absence of an obligation is not a status. */
export function RetentionBadge({
  state,
  retentionUntil,
  className,
}: {
  state: RetentionState;
  retentionUntil: string | null;
  className?: string;
}) {
  if (state === 'NONE' || !retentionUntil) return null;
  const label =
    state === 'OVERDUE'
      ? `Retention expired ${formatIsoDate(retentionUntil)}`
      : `Delete by ${formatIsoDate(retentionUntil)}`;
  return (
    <span
      className={cn('rounded border px-1.5 py-0.5 text-[10px] font-medium', CLASSES[state], className)}
    >
      {label}
    </span>
  );
}
