'use client';

import { useState, useTransition } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { retestFindingAction } from '@/lib/actions/findings';
import { humanize } from '@/lib/format';
import { RETEST_OUTCOMES, type FindingStatus, type RetestOutcome } from '@/db/schema/enums';
import type { Finding } from '@/db/schema';

/**
 * Verification pass. Kept out of the autosaved body fields on purpose: recording a
 * retest is a deliberate act with a date attached, not an incidental edit, and it can
 * change the finding's status.
 */
export function RetestPanel({ finding }: { finding: Finding }) {
  const [pending, startTransition] = useTransition();
  const [outcome, setOutcome] = useState<RetestOutcome>(finding.retestOutcome);
  const [notes, setNotes] = useState(finding.retestNotes ?? '');
  const [alsoSetStatus, setAlsoSetStatus] = useState(true);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** A confirmed fix normally implies REMEDIATED; the assessor stays in control of it. */
  const impliedStatus: FindingStatus | undefined =
    outcome === 'FIXED' ? 'REMEDIATED' : outcome === 'NOT_FIXED' ? 'CONFIRMED' : undefined;

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await retestFindingAction({
        id: finding.id,
        retestOutcome: outcome,
        retestNotes: notes || null,
        status: alsoSetStatus ? impliedStatus : undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // The action revalidates the workspace route; the header badge updates from there.
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs" htmlFor="retest-outcome">
            Outcome
          </Label>
          <EnumSelect
            id="retest-outcome"
            value={outcome}
            options={RETEST_OUTCOMES}
            onChange={setOutcome}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Last retested</Label>
          <p className="flex h-9 items-center text-sm text-muted-foreground">
            {finding.retestAt
              ? finding.retestAt.toISOString().slice(0, 10)
              : 'Not yet retested'}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs" htmlFor="retest-notes">
          Retest notes
        </Label>
        <Textarea
          id="retest-notes"
          rows={5}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="What was retested, against which build, and what the result was. This is printed in the report."
        />
      </div>

      {impliedStatus && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={alsoSetStatus}
            onChange={(event) => setAlsoSetStatus(event.target.checked)}
          />
          Also set the finding status to <strong>{humanize(impliedStatus)}</strong>
        </label>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button onClick={submit} disabled={pending} size="sm">
          {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
          Record retest
        </Button>
        {saved && (
          <span className="flex items-center gap-1.5 text-sm text-emerald-700">
            <Check className="size-4" /> Recorded
          </span>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          Stamped with today&apos;s date and written to the audit log.
        </span>
      </div>
    </div>
  );
}
