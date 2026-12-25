'use client';

import { useState, useTransition } from 'react';
import { BookOpen, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { SeverityBadge } from '@/components/severity-badge';
import {
  importTemplateAction,
  listScopeTemplatesAction,
  templateVariablePreviewAction,
  type TemplateOption,
} from '@/lib/actions/knowledge-base';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import type { ResolvedVariable } from '@/lib/validation/template-variables';

const SOURCE_LABEL: Record<ResolvedVariable['source'], string> = {
  EXPLICIT: 'entered',
  PROJECT: 'from project',
  TEMPLATE_DEFAULT: 'template default',
  UNRESOLVED: 'needs a value',
};

/**
 * Import from the knowledge base. Variables are resolved from the project's globals
 * first and only the gaps are prompted for, so a repeat finding is two clicks rather
 * than a re-typed writeup.
 *
 * The template list is fetched when the dialog opens, not with the page: most visits to
 * the workspace never open it, and the list is filtered to the project's scope anyway.
 */
export function ImportTemplateDialog({ assessmentId }: { assessmentId: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  /** `null` until the first fetch resolves; distinguishes "loading" from "none match". */
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<TemplateOption | null>(null);
  const [variables, setVariables] = useState<ResolvedVariable[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = (templates ?? []).filter((template) => {
    const haystack = `${template.title} ${template.tags.join(' ')} ${template.cweId ?? ''}`;
    return haystack.toLowerCase().includes(query.toLowerCase());
  });

  function load() {
    startTransition(async () => {
      const result = await listScopeTemplatesAction(assessmentId);
      if (!result.ok) {
        setError(result.error);
        setTemplates([]);
        return;
      }
      setTemplates(result.data);
    });
  }

  function choose(template: TemplateOption) {
    setSelected(template);
    setError(null);
    setValues({});
    startTransition(async () => {
      const preview = await templateVariablePreviewAction(template.id, assessmentId);
      if (!preview.ok) {
        setError(preview.error);
        return;
      }
      setVariables(preview.data.variables);
    });
  }

  function submit() {
    if (!selected) return;
    setError(null);
    startTransition(async () => {
      const response = await importTemplateAction({
        templateId: selected.id,
        assessmentId,
        placeholders: values,
      });
      if (!response.ok) {
        setError(response.error);
        return;
      }
      const parts = [`Created ${response.data.ref}.`];
      if (response.data.duplicateOfFindingRef) {
        parts.push(
          `Note: ${response.data.duplicateOfFindingRef} already came from this template.`,
        );
      }
      if (response.data.unresolvedPlaceholders.length > 0) {
        parts.push(
          `Unfilled: ${response.data.unresolvedPlaceholders.map((name) => `{{${name}}}`).join(', ')}.`,
        );
      }
      // The action revalidates the workspace route, so the new finding appears in the list.
      setNotice(parts.join(' '));
    });
  }

  function reset() {
    setSelected(null);
    setVariables([]);
    setValues({});
    setNotice(null);
    setError(null);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          load();
        } else {
          reset();
          setTemplates(null);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <BookOpen className="mr-1.5 size-4" />
        Import from knowledge base
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {selected ? selected.title : 'Import from the knowledge base'}
          </DialogTitle>
          <DialogDescription>
            {selected
              ? 'Fill any variable the project cannot supply, then insert.'
              : 'Only templates matching this project’s scope are listed.'}
          </DialogDescription>
        </DialogHeader>

        {notice ? (
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>
        ) : selected ? (
          <div className="space-y-3">
            {variables.length === 0 && !pending && (
              <p className="text-sm text-muted-foreground">
                This template has no variables — it will be inserted as written.
              </p>
            )}
            {variables.map((variable) => (
              <div key={variable.name} className="space-y-1.5">
                <Label htmlFor={`var-${variable.name}`} className="flex items-center gap-2 text-xs">
                  <span className="font-mono">{`{{${variable.name}}}`}</span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                      variable.source === 'UNRESOLVED'
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'text-muted-foreground'
                    }`}
                  >
                    {SOURCE_LABEL[variable.source]}
                  </span>
                </Label>
                <Input
                  id={`var-${variable.name}`}
                  value={values[variable.name] ?? variable.value}
                  placeholder={variable.source === 'UNRESOLVED' ? 'Required' : undefined}
                  onChange={(event) =>
                    setValues((current) => ({ ...current, [variable.name]: event.target.value }))
                  }
                />
              </div>
            ))}
            {error && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <Input
              placeholder="Search by title, tag or CWE…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoFocus
            />
            <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
              {templates === null && (
                <li className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Loading templates…
                </li>
              )}
              {templates !== null && filtered.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No templates match.
                </li>
              )}
              {filtered.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    onClick={() => choose(template)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent"
                  >
                    <SeverityBadge severity={template.defaultSeverity} short />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{template.title}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {ASSESSMENT_TYPE_LABELS[template.assessmentType]}
                        {template.cweId ? ` · ${template.cweId}` : ''}
                        {template.tags.length > 0 ? ` · ${template.tags.join(', ')}` : ''}
                      </span>
                    </span>
                    {template.usageCount > 0 && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        used {template.usageCount}×
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {error && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {notice ? (
            <>
              <Button variant="outline" onClick={reset}>
                Import another
              </Button>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </>
          ) : selected ? (
            <>
              <Button variant="outline" onClick={reset}>
                Back
              </Button>
              <Button onClick={submit} disabled={pending}>
                {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
                Insert finding
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
