'use client';

import { useState, useTransition } from 'react';
import { ChevronDown, ChevronRight, Loader2, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deleteVariableAction, upsertVariableAction } from '@/lib/actions/assessments';
import type { AssessmentVariable } from '@/db/schema';

/**
 * Project-level template variables. Entered once here, then filled into every
 * knowledge-base import automatically — the target host does not get retyped per
 * finding.
 */
export function ProjectVariablesPanel({
  assessmentId,
  variables,
}: {
  assessmentId: string;
  variables: AssessmentVariable[];
}) {
  const [open, setOpen] = useState(variables.length === 0);
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function add() {
    if (!name.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await upsertVariableAction({ assessmentId, name: name.trim(), value });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setName('');
      setValue('');
    });
  }

  return (
    <section className="rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium"
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        Project variables
        <span className="text-xs font-normal text-muted-foreground">
          {variables.length} defined — used to auto-fill template placeholders
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t px-4 py-3">
          {variables.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {variables.map((variable) => (
                <li
                  key={variable.id}
                  className="flex items-center gap-2 rounded border bg-background px-2 py-1 text-xs"
                >
                  <span className="font-mono">{`{{${variable.name}}}`}</span>
                  <span className="max-w-64 truncate text-muted-foreground">{variable.value}</span>
                  <button
                    type="button"
                    aria-label={`Delete ${variable.name}`}
                    onClick={() =>
                      startTransition(async () => {
                        await deleteVariableAction(variable.id, assessmentId);
                      })
                    }
                  >
                    <X className="size-3 text-muted-foreground hover:text-destructive" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-40 font-mono text-xs"
            />
            <Input
              placeholder="value"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              className="w-64 text-xs"
              onKeyDown={(event) => {
                if (event.key === 'Enter') add();
              }}
            />
            <Button size="sm" variant="secondary" onClick={add} disabled={pending}>
              {pending ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              ) : (
                <Plus className="mr-1.5 size-3.5" />
              )}
              Add
            </Button>
            {error && (
              <span role="alert" className="text-xs text-destructive">
                {error}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
