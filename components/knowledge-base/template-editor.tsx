'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { deleteTemplateAction, upsertTemplateAction } from '@/lib/actions/knowledge-base';
import { extractPlaceholders } from '@/lib/validation/knowledge-base';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import { ASSESSMENT_TYPES, SEVERITIES, type AssessmentType, type Severity } from '@/db/schema/enums';
import type { TemplateVariable } from '@/lib/validation/template-variables';

interface TemplateDraft {
  id?: string;
  title: string;
  assessmentType: AssessmentType;
  cweId: string | null;
  defaultSeverity: Severity;
  defaultCvssVector: string | null;
  descriptionTemplate: string;
  impactTemplate: string;
  remediationTemplate: string;
  tags: string[];
  variables: TemplateVariable[];
}

const EMPTY: TemplateDraft = {
  title: '',
  assessmentType: 'PENTEST',
  cweId: null,
  defaultSeverity: 'MEDIUM',
  defaultCvssVector: null,
  descriptionTemplate: '',
  impactTemplate: '',
  remediationTemplate: '',
  tags: [],
  variables: [],
};

/**
 * Create/edit a template. Placeholders are detected from the bodies as they are typed
 * and offered for declaration, so the author sets labels and defaults rather than
 * leaving the import dialog to prompt with bare token names.
 */
export function TemplateEditor({ template }: { template?: TemplateDraft }) {
  const router = useRouter();
  const [open, setOpen] = useState(Boolean(template));
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<TemplateDraft>(template ?? EMPTY);
  const [tagText, setTagText] = useState((template ?? EMPTY).tags.join(', '));
  const [error, setError] = useState<string | null>(null);

  const detected = useMemo(
    () =>
      extractPlaceholders(
        draft.title,
        draft.descriptionTemplate,
        draft.impactTemplate,
        draft.remediationTemplate,
      ),
    [draft.title, draft.descriptionTemplate, draft.impactTemplate, draft.remediationTemplate],
  );

  function variableFor(name: string): TemplateVariable {
    return (
      draft.variables.find((variable) => variable.name === name) ?? {
        name,
        label: name,
        type: 'TEXT',
        required: false,
      }
    );
  }

  function patchVariable(name: string, patch: Partial<TemplateVariable>) {
    const existing = variableFor(name);
    const next = { ...existing, ...patch };
    setDraft({
      ...draft,
      variables: [...draft.variables.filter((variable) => variable.name !== name), next],
    });
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await upsertTemplateAction({
        id: draft.id,
        title: draft.title,
        assessmentType: draft.assessmentType,
        cweId: draft.cweId || null,
        defaultSeverity: draft.defaultSeverity,
        defaultCvssVector: draft.defaultCvssVector || null,
        descriptionTemplate: draft.descriptionTemplate,
        impactTemplate: draft.impactTemplate,
        remediationTemplate: draft.remediationTemplate,
        // Only declarations for placeholders that actually appear are persisted.
        variables: detected.map((name) => variableFor(name)),
        tags: tagText
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push('/knowledge-base');
      if (!draft.id) {
        setDraft(EMPTY);
        setTagText('');
        setOpen(false);
      }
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
        {draft.id ? `Editing: ${draft.title || 'untitled'}` : 'New template'}
      </button>

      {open && (
        <div className="space-y-4 border-t px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="kb-title">Title</Label>
              <Input
                id="kb-title"
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                placeholder="SQL Injection in {{parameter}}"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-type">Activity</Label>
              <select
                id="kb-type"
                value={draft.assessmentType}
                onChange={(event) =>
                  setDraft({ ...draft, assessmentType: event.target.value as AssessmentType })
                }
                className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
              >
                {ASSESSMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ASSESSMENT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-severity">Default severity</Label>
              <select
                id="kb-severity"
                value={draft.defaultSeverity}
                onChange={(event) =>
                  setDraft({ ...draft, defaultSeverity: event.target.value as Severity })
                }
                className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
              >
                {SEVERITIES.map((severity) => (
                  <option key={severity} value={severity}>
                    {severity}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-cwe">CWE</Label>
              <Input
                id="kb-cwe"
                value={draft.cweId ?? ''}
                onChange={(event) => setDraft({ ...draft, cweId: event.target.value })}
                placeholder="CWE-89"
                className="font-mono text-xs"
              />
            </div>
          </div>

          <Tabs defaultValue="description">
            <TabsList>
              <TabsTrigger value="description">Description</TabsTrigger>
              <TabsTrigger value="impact">Impact</TabsTrigger>
              <TabsTrigger value="remediation">Remediation</TabsTrigger>
              <TabsTrigger value="variables">Variables ({detected.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="description">
              <Textarea
                rows={10}
                className="font-mono text-xs"
                value={draft.descriptionTemplate}
                onChange={(event) =>
                  setDraft({ ...draft, descriptionTemplate: event.target.value })
                }
                placeholder="Use {{target}}, {{parameter}} … for values that change per engagement."
              />
            </TabsContent>
            <TabsContent value="impact">
              <Textarea
                rows={10}
                className="font-mono text-xs"
                value={draft.impactTemplate}
                onChange={(event) => setDraft({ ...draft, impactTemplate: event.target.value })}
              />
            </TabsContent>
            <TabsContent value="remediation">
              <Textarea
                rows={10}
                className="font-mono text-xs"
                value={draft.remediationTemplate}
                onChange={(event) =>
                  setDraft({ ...draft, remediationTemplate: event.target.value })
                }
              />
            </TabsContent>
            <TabsContent value="variables" className="space-y-2 pt-2">
              {detected.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No placeholders yet. Write {'{{target}}'} in a body above and it appears here
                  for you to label.
                </p>
              )}
              {detected.map((name) => {
                const variable = variableFor(name);
                return (
                  <div key={name} className="flex flex-wrap items-center gap-2">
                    <span className="w-40 shrink-0 font-mono text-xs">{`{{${name}}}`}</span>
                    <Input
                      className="w-48 text-xs"
                      placeholder="Label"
                      value={variable.label ?? ''}
                      onChange={(event) => patchVariable(name, { label: event.target.value })}
                    />
                    <Input
                      className="w-56 text-xs"
                      placeholder="Default value (optional)"
                      value={variable.defaultValue ?? ''}
                      onChange={(event) =>
                        patchVariable(name, { defaultValue: event.target.value })
                      }
                    />
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        className="size-3.5"
                        checked={variable.required}
                        onChange={(event) =>
                          patchVariable(name, { required: event.target.checked })
                        }
                      />
                      required
                    </label>
                  </div>
                );
              })}
            </TabsContent>
          </Tabs>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="kb-tags">Tags</Label>
              <Input
                id="kb-tags"
                value={tagText}
                onChange={(event) => setTagText(event.target.value)}
                placeholder="injection, owasp-a03"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kb-cvss">Default CVSS vector</Label>
              <Input
                id="kb-cvss"
                value={draft.defaultCvssVector ?? ''}
                onChange={(event) => setDraft({ ...draft, defaultCvssVector: event.target.value })}
                className="font-mono text-xs"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2">
            <Button onClick={save} disabled={pending}>
              {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
              {draft.id ? 'Save changes' : 'Create template'}
            </Button>
            {draft.id && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  startTransition(async () => {
                    if (!confirm(`Delete "${draft.title}"?`)) return;
                    await deleteTemplateAction(draft.id as string);
                    router.push('/knowledge-base');
                  })
                }
              >
                <Trash2 className="mr-1.5 size-4" />
                Delete
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
