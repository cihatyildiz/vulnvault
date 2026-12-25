'use client';

import { useState, useTransition } from 'react';
import { CalendarClock, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { setRetentionAction } from '@/lib/actions/retention';
import { retentionState } from '@/lib/validation/retention';
import { PurgeDialog } from './purge-dialog';
import { RetentionBadge } from './retention-badge';

/**
 * Where the contractual deletion date lives on a project. Editable on archived projects
 * on purpose — that is when the clock usually starts.
 */
export function RetentionPanel({
  assessmentId,
  title,
  retentionUntil,
  retentionNote,
  archived,
}: {
  assessmentId: string;
  title: string;
  retentionUntil: string | null;
  retentionNote: string | null;
  archived: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState(retentionUntil ?? '');
  const [note, setNote] = useState(retentionNote ?? '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = date !== (retentionUntil ?? '') || note !== (retentionNote ?? '');
  const state = retentionState(retentionUntil);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await setRetentionAction({
        assessmentId,
        retentionUntil: date || null,
        retentionNote: note.trim() || null,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  return (
    <section className="rounded-lg border bg-card" aria-labelledby="retention-heading">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <h2 id="retention-heading" className="flex items-center gap-2 text-sm font-medium">
          <CalendarClock className="size-4" />
          Retention
        </h2>
        <RetentionBadge state={state} retentionUntil={retentionUntil} />
        <span className="text-xs text-muted-foreground">
          {state === 'NONE'
            ? 'No deletion date set — client data is kept indefinitely.'
            : 'Nothing is deleted automatically; the date makes the obligation visible.'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {archived ? (
            <PurgeDialog assessmentId={assessmentId} title={title} />
          ) : (
            <span className="text-xs text-muted-foreground">
              Archive the project to enable permanent deletion.
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-t px-4 py-3">
        <div className="space-y-1.5">
          <Label htmlFor="retention-until" className="text-xs">
            Delete client data by
          </Label>
          <Input
            id="retention-until"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="w-44"
          />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor="retention-note" className="text-xs">
            Source of the obligation
          </Label>
          <Input
            id="retention-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="MSA §12.3 — 90 days after report delivery"
          />
        </div>
        <Button size="sm" variant="secondary" onClick={save} disabled={!dirty || pending}>
          {pending ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" />
          ) : saved ? (
            <Check className="mr-1.5 size-3.5 text-emerald-600" />
          ) : null}
          {saved ? 'Saved' : 'Save retention'}
        </Button>
        {error && (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
      </div>
    </section>
  );
}
