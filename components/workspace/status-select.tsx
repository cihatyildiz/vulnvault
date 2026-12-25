'use client';

import { useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { updateAssessmentAction } from '@/lib/actions/assessments';
import { ACTIVE_STATUSES, STATUS_HINTS, STATUS_LABELS } from '@/lib/validation/project-status';
import type { AssessmentStatus } from '@/db/schema/enums';

/**
 * Moves a project along its lifecycle. ARCHIVED is deliberately absent — archiving is a
 * separate deliberate action with its own confirmation, not a value in a dropdown.
 */
export function StatusSelect({
  assessmentId,
  status,
}: {
  assessmentId: string;
  status: AssessmentStatus;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [value, setValue] = useState<AssessmentStatus>(status);

  function change(next: AssessmentStatus) {
    const previous = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const result = await updateAssessmentAction({ id: assessmentId, status: next });
      if (!result.ok) {
        setValue(previous);
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Project status"
        value={value}
        disabled={pending}
        onChange={(event) => change(event.target.value as AssessmentStatus)}
        className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
        title={STATUS_HINTS[value]}
      >
        {ACTIVE_STATUSES.map((option) => (
          <option key={option} value={option}>
            {STATUS_LABELS[option]}
          </option>
        ))}
      </select>
      {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
