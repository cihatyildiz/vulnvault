'use client';

import { useState, useTransition } from 'react';
import { BookmarkPlus, Loader2, Plus, X } from 'lucide-react';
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
import { saveFindingAsTemplateAction } from '@/lib/actions/knowledge-base';
import { VARIABLE_NAME_PATTERN } from '@/lib/validation/template-variables';
import type { Finding } from '@/db/schema';

interface Rule {
  literal: string;
  variable: string;
  required: boolean;
}

/**
 * Saves a finding into the knowledge base, replacing the target-specific literals with
 * `{{variable}}` tokens. Without the parameterisation step the saved template is a
 * frozen copy of one engagement's writeup and gets edited by hand every time.
 */
export function SaveAsTemplateDialog({
  finding,
  draft,
}: {
  finding: Finding;
  draft: { title: string; description: string; impact: string; remediation: string };
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(draft.title);
  const [tags, setTags] = useState('');
  const [rules, setRules] = useState<Rule[]>([{ literal: '', variable: '', required: true }]);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveGlobals, setSaveGlobals] = useState(false);

  const bodies = `${draft.title}\n${draft.description}\n${draft.impact}\n${draft.remediation}`;

  function occurrences(literal: string): number {
    if (!literal) return 0;
    return bodies.split(literal).length - 1;
  }

  function submit() {
    setError(null);
    const usable = rules.filter((rule) => rule.literal.trim() && rule.variable.trim());
    const invalid = usable.find((rule) => !VARIABLE_NAME_PATTERN.test(rule.variable));
    if (invalid) {
      setError(`"${invalid.variable}" is not a usable variable name.`);
      return;
    }

    startTransition(async () => {
      const response = await saveFindingAsTemplateAction({
        findingId: finding.id,
        title: title.trim() || undefined,
        tags: tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        parameterize: usable.map((rule) => ({
          literal: rule.literal,
          variable: rule.variable,
          required: rule.required,
        })),
        saveLiteralsAsProjectVariables: saveGlobals,
      });

      if (!response.ok) {
        setError(response.error);
        return;
      }
      const counts = Object.entries(response.data.replacements);
      setResult(
        counts.length === 0
          ? 'Saved with no substitutions — the template is a verbatim copy.'
          : `Saved. Substituted ${counts.map(([name, n]) => `{{${name}}} ×${n}`).join(', ')}.`,
      );
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setResult(null);
          setError(null);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
          <BookmarkPlus className="mr-1.5 size-4" />
          Save as template
        </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Save {finding.ref} to the knowledge base</DialogTitle>
          <DialogDescription>
            Replace engagement-specific values with variables so the next review can reuse
            this writeup.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{result}</p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-title">Template title</Label>
              <Input id="tpl-title" value={title} onChange={(event) => setTitle(event.target.value)} />
            </div>

            <div className="space-y-2">
              <Label>Parameterise</Label>
              {rules.map((rule, index) => {
                const count = occurrences(rule.literal);
                return (
                  <div key={index} className="flex items-center gap-2">
                    <Input
                      placeholder="Literal text in the finding"
                      value={rule.literal}
                      className="font-mono text-xs"
                      onChange={(event) => {
                        const next = [...rules];
                        next[index] = { ...rule, literal: event.target.value };
                        setRules(next);
                      }}
                    />
                    <span className="text-xs text-muted-foreground">→</span>
                    <Input
                      placeholder="variableName"
                      value={rule.variable}
                      className="w-40 font-mono text-xs"
                      onChange={(event) => {
                        const next = [...rules];
                        next[index] = { ...rule, variable: event.target.value };
                        setRules(next);
                      }}
                    />
                    <span
                      className={`w-16 shrink-0 text-right text-[11px] ${
                        rule.literal && count === 0 ? 'text-amber-700' : 'text-muted-foreground'
                      }`}
                    >
                      {rule.literal ? `${count} match${count === 1 ? '' : 'es'}` : ''}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove rule"
                      className="rounded border p-1.5 hover:bg-accent"
                      onClick={() => setRules(rules.filter((_, i) => i !== index))}
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className="flex items-center gap-1.5 rounded border border-dashed px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent"
                onClick={() => setRules([...rules, { literal: '', variable: '', required: true }])}
              >
                <Plus className="size-3.5" />
                Add substitution
              </button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-tags">Tags</Label>
              <Input
                id="tpl-tags"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="injection, owasp-a03"
              />
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={saveGlobals}
                onChange={(event) => setSaveGlobals(event.target.checked)}
              />
              Also save these literals as project variables
            </label>

            {error && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => setOpen(false)}>Close</Button>
          ) : (
            <Button onClick={submit} disabled={pending}>
              {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save template
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
