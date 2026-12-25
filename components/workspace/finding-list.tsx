'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, GripVertical, Loader2 } from 'lucide-react';
import { SeverityBadge, StatusBadge } from '@/components/severity-badge';
import { reorderFindingsAction } from '@/lib/actions/findings';
import type { FindingStatus, Severity } from '@/db/schema/enums';

export interface FindingRow {
  id: string;
  ref: string;
  title: string;
  severity: Severity;
  status: FindingStatus;
  cvssScore: string | null;
}

/**
 * The workspace finding list.
 *
 * In manual order it becomes reorderable. Ordering is exposed both as drag-and-drop and
 * as per-row up/down buttons: drag is what an assessor reaches for, and the buttons are
 * the keyboard and screen-reader path — the accessibility gate would fail a drag-only
 * control, and a list nobody can reorder without a mouse is not finished.
 *
 * The new order is written immediately and optimistically. A failed write reverts the
 * list rather than leaving the screen disagreeing with the database.
 */
export function FindingList({
  assessmentId,
  rows,
  selectedId,
  manual,
  readOnly = false,
  query,
}: {
  assessmentId: string;
  rows: FindingRow[];
  selectedId?: string;
  /** Reordering only makes sense when the list is actually in manual order. */
  manual: boolean;
  readOnly?: boolean;
  /** Preserved on each row's link so filters survive selecting a finding. */
  query: string;
}) {
  const [order, setOrder] = useState<FindingRow[]>(rows);
  const [adopted, setAdopted] = useState<FindingRow[]>(rows);
  const [pending, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Re-adopt the server's rows whenever they change and no write is in flight.
  if (!pending && rows !== adopted) {
    setAdopted(rows);
    setOrder(rows);
  }

  const reorderable = manual && !readOnly;

  function persist(next: FindingRow[]) {
    const previous = order;
    setOrder(next);
    setError(null);
    startTransition(async () => {
      const result = await reorderFindingsAction(
        assessmentId,
        next.map((row) => row.id),
      );
      if (!result.ok) {
        setOrder(previous);
        setError(result.error);
      }
    });
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const a = next[index];
    const b = next[target];
    if (!a || !b) return;
    next[index] = b;
    next[target] = a;
    persist(next);
  }

  function dropOn(targetId: string) {
    if (!dragging || dragging === targetId) return;
    const from = order.findIndex((row) => row.id === dragging);
    const to = order.findIndex((row) => row.id === targetId);
    if (from === -1 || to === -1) return;
    const next = [...order];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    persist(next);
  }

  if (order.length === 0) {
    return (
      <ul className="flex-1 divide-y overflow-y-auto">
        <li className="px-3 py-10 text-center text-sm text-muted-foreground">
          No findings yet. Use <strong>New finding</strong> or import from the knowledge base.
        </li>
      </ul>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="border-t px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <ul className="flex-1 divide-y overflow-y-auto">
        {order.map((finding, index) => {
          const active = finding.id === selectedId;
          return (
            <li
              key={finding.id}
              draggable={reorderable}
              onDragStart={() => setDragging(finding.id)}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => {
                if (reorderable && dragging) event.preventDefault();
              }}
              onDrop={(event) => {
                if (!reorderable) return;
                event.preventDefault();
                dropOn(finding.id);
                setDragging(null);
              }}
              className={dragging === finding.id ? 'opacity-50' : undefined}
            >
              <div className={`flex items-start ${active ? 'bg-accent' : ''}`}>
                {reorderable && (
                  <span className="flex flex-col items-center gap-0.5 py-2 pl-2">
                    <GripVertical
                      className="size-3.5 cursor-grab text-muted-foreground"
                      aria-hidden
                    />
                    <button
                      type="button"
                      aria-label={`Move ${finding.ref} up`}
                      className="rounded px-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      disabled={pending || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp className="size-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${finding.ref} down`}
                      className="rounded px-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      disabled={pending || index === order.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown className="size-3" />
                    </button>
                  </span>
                )}
                <Link
                  href={`/assessments/${assessmentId}?finding=${finding.id}${query}`}
                  className="flex min-w-0 flex-1 items-start gap-2 px-3 py-2.5 hover:bg-accent"
                >
                  <SeverityBadge severity={finding.severity} short className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium" title={finding.title}>
                      {finding.title}
                    </span>
                    <span className="mt-1 flex items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {finding.ref}
                      </span>
                      <StatusBadge status={finding.status} />
                      {finding.cvssScore && (
                        <span className="text-[11px] text-muted-foreground">
                          {finding.cvssScore}
                        </span>
                      )}
                    </span>
                  </span>
                  {pending && active && (
                    <Loader2 className="mt-0.5 size-3.5 animate-spin text-muted-foreground" />
                  )}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
