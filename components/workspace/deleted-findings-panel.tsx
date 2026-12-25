'use client';

import { useState, useTransition } from 'react';
import { ChevronDown, ChevronRight, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { SeverityBadge } from '@/components/severity-badge';
import { restoreFindingAction } from '@/lib/actions/findings';
import type { Severity } from '@/db/schema/enums';

export interface DeletedFinding {
  id: string;
  ref: string;
  title: string;
  severity: Severity;
  deletedAt: string | null;
}

/**
 * Restores a soft-deleted finding. Deletion has always been recoverable in the database;
 * without this the only route back was a manual SQL update, which is not a recovery story
 * for someone who deleted the wrong row mid-engagement.
 */
export function DeletedFindingsPanel({
  assessmentId,
  findings,
  disabled = false,
}: {
  assessmentId: string;
  findings: DeletedFinding[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (findings.length === 0) return null;

  function restore(id: string) {
    setError(null);
    setBusyId(id);
    startTransition(async () => {
      const result = await restoreFindingAction(id, assessmentId);
      if (!result.ok) setError(result.error);
      setBusyId(null);
    });
  }

  return (
    <div className="border-t">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs text-muted-foreground hover:bg-accent"
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        <Trash2 className="size-3.5" />
        Deleted ({findings.length})
      </button>

      {open && (
        <div className="max-h-64 overflow-y-auto border-t">
          {error && (
            <p role="alert" className="px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          <ul className="divide-y">
            {findings.map((finding) => (
              <li key={finding.id} className="flex items-center gap-2 px-3 py-2">
                <SeverityBadge severity={finding.severity} short />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm line-through" title={finding.title}>
                    {finding.title}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {finding.ref}
                    {finding.deletedAt ? ` · deleted ${finding.deletedAt.slice(0, 10)}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
                  disabled={disabled || pending}
                  onClick={() => restore(finding.id)}
                >
                  {pending && busyId === finding.id ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RotateCcw className="size-3" />
                  )}
                  Restore
                </button>
              </li>
            ))}
          </ul>
          <p className="px-3 py-2 text-[11px] text-muted-foreground">
            Restoring returns the finding to the list and to any report it was attached to.
            Permanent removal happens only when the project is purged.
          </p>
        </div>
      )}
    </div>
  );
}
