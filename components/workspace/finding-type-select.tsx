'use client';

import { useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { updateFindingAction } from '@/lib/actions/findings';
import { ASSESSMENT_TYPE_LABELS, shapeForActivity } from '@/lib/validation/custom-fields';
import type { AssessmentType } from '@/db/schema/enums';

/**
 * Changes a finding's activity type.
 *
 * Previously fixed at creation, which meant dropping an activity from a project's scope
 * required deleting its findings first — the tool refused the edit an assessor actually
 * wanted. It is a deliberate control rather than part of the autosaved draft, because
 * moving to a type with a different attribute shape discards the type-specific
 * attributes: the two sets share no fields, so nothing can be carried across.
 */
export function FindingTypeSelect({
  findingId,
  type,
  scopeTypes,
  onRetyped,
  disabled = false,
}: {
  findingId: string;
  type: AssessmentType;
  /** The project's selected activities — the only types a finding may hold. */
  scopeTypes: AssessmentType[];
  /** Called after the write lands, so the editor can adopt the new attribute shape. */
  onRetyped: (next: AssessmentType) => void;
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const options = scopeTypes.includes(type) ? scopeTypes : [type, ...scopeTypes];

  function change(next: AssessmentType) {
    if (next === type) return;
    setError(null);

    const losesAttributes = shapeForActivity(next) !== shapeForActivity(type);
    if (losesAttributes) {
      const confirmed = confirm(
        `Change this finding from ${ASSESSMENT_TYPE_LABELS[type]} to ` +
          `${ASSESSMENT_TYPE_LABELS[next]}?\n\n` +
          'These record different attributes, so the type-specific fields on the ' +
          'Attributes tab will be cleared. The title, bodies, severity, CVSS and evidence ' +
          'are unaffected.',
      );
      if (!confirmed) return;
    }

    startTransition(async () => {
      const result = await updateFindingAction({ id: findingId, type: next });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // The action revalidates the workspace list; the editor adopts the new shape.
      onRetyped(next);
    });
  }

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium" htmlFor="finding-type">
        Activity type
      </label>
      <div className="flex items-center gap-2">
        <select
          id="finding-type"
          value={type}
          disabled={disabled || pending}
          onChange={(event) => change(event.target.value as AssessmentType)}
          className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {ASSESSMENT_TYPE_LABELS[option]}
            </option>
          ))}
        </select>
        {pending && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
      </div>
      {error && (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
