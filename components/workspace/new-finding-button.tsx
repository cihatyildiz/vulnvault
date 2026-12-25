'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createFindingAction } from '@/lib/actions/findings';
import { ASSESSMENT_TYPE_LABELS, emptyCustomFields } from '@/lib/validation/custom-fields';
import type { AssessmentType } from '@/db/schema/enums';

/**
 * Creates a blank finding. When the project has more than one activity in scope the
 * type has to be chosen, because it determines which attribute set the finding carries.
 */
/**
 * Creates an empty finding and opens it. When the project's scope covers more than one
 * activity this becomes a menu, because the type decides which attribute form the editor
 * shows — changeable afterwards, but it discards the attributes when the shape differs.
 */
export function NewFindingButton({
  assessmentId,
  scopeTypes,
}: {
  assessmentId: string;
  scopeTypes: AssessmentType[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [type, setType] = useState<AssessmentType>(scopeTypes[0] ?? 'CUSTOM');
  const [error, setError] = useState<string | null>(null);

  function create(chosen: AssessmentType) {
    setError(null);
    startTransition(async () => {
      const result = await createFindingAction({
        assessmentId,
        type: chosen,
        title: 'Untitled finding',
        customFields: emptyCustomFields(chosen),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/assessments/${assessmentId}?finding=${result.data.id}`);
    });
  }

  return (
    <div className="flex items-center gap-2">
      {scopeTypes.length > 1 && (
        <select
          aria-label="Finding type"
          value={type}
          onChange={(event) => setType(event.target.value as AssessmentType)}
          className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
        >
          {scopeTypes.map((scopeType) => (
            <option key={scopeType} value={scopeType}>
              {ASSESSMENT_TYPE_LABELS[scopeType]}
            </option>
          ))}
        </select>
      )}
      <Button size="sm" onClick={() => create(type)} disabled={pending}>
        {pending ? (
          <Loader2 className="mr-1.5 size-4 animate-spin" />
        ) : (
          <Plus className="mr-1.5 size-4" />
        )}
        New finding
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
