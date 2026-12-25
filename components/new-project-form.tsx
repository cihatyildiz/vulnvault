'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ContactRows,
  EMPTY_CONTACT,
  toClientContacts,
  type ContactDraft,
} from '@/components/contacts/contact-editor';
import { createAssessmentAction } from '@/lib/actions/assessments';
import { ASSESSMENT_TYPES, type AssessmentType } from '@/db/schema/enums';
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_LABELS,
  ASSESSMENT_TYPE_LABELS,
  CATEGORY_BY_ACTIVITY,
  REF_PREFIX_BY_ACTIVITY,
} from '@/lib/validation/custom-fields';

/**
 * Project creation. Scope is a grouped multi-select because a security review is
 * routinely several disciplines at once, and because they are reported separately —
 * external web testing and external network testing produce differently shaped findings.
 *
 * The first activity selected is the primary one: it supplies the default type for new
 * findings and the reference prefix.
 */
export function NewProjectForm({ onCreated }: { onCreated?: () => void } = {}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AssessmentType[]>(['EXTERNAL_WEB_APP']);
  const [contacts, setContacts] = useState<ContactDraft[]>([{ ...EMPTY_CONTACT }]);

  function toggle(type: AssessmentType) {
    setSelected((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    );
  }

  const primary = selected[0];

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);

    if (!primary) {
      setError('Select at least one activity for the project scope.');
      return;
    }

    startTransition(async () => {
      const result = await createAssessmentAction({
        title: String(form.get('title') ?? ''),
        clientOrProjectName: String(form.get('client') ?? ''),
        leadAssessor: String(form.get('lead') ?? ''),
        type: primary,
        activityTypes: selected,
        findingRefPrefix: String(form.get('prefix') ?? '') || REF_PREFIX_BY_ACTIVITY[primary],
        startDate: String(form.get('startDate') ?? '') || undefined,
        clientContacts: toClientContacts(contacts),
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }
      onCreated?.();
      router.push(`/assessments/${result.data.id}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="title">Project title</Label>
          <Input id="title" name="title" required placeholder="Q4 External Assessment" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="client">Client / project name</Label>
          <Input id="client" name="client" required placeholder="Acme Corp" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lead">Lead assessor</Label>
          <Input id="lead" name="lead" required placeholder="Your name" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="startDate">Start date</Label>
          <Input id="startDate" name="startDate" type="date" />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">
          Scope — select every activity this review covers
        </legend>
        {ACTIVITY_CATEGORIES.map((category) => {
          const types = ASSESSMENT_TYPES.filter(
            (type) => CATEGORY_BY_ACTIVITY[type] === category,
          );
          return (
            <div key={category} className="space-y-1.5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {ACTIVITY_CATEGORY_LABELS[category]}
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {types.map((type) => {
                  const checked = selected.includes(type);
                  const isPrimary = selected.indexOf(type) === 0;
                  return (
                    <label
                      key={type}
                      className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                        checked ? 'border-primary bg-accent' : 'border-input'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={checked}
                        onChange={() => toggle(type)}
                        aria-label={ASSESSMENT_TYPE_LABELS[type]}
                      />
                      <span className="flex-1">{ASSESSMENT_TYPE_LABELS[type]}</span>
                      {isPrimary && (
                        <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground">
                          primary
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">
          The first activity selected is the default type for new findings. A finding can
          only use a type that is in scope, and disciplines that record different
          attributes get different input forms.
        </p>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Client contacts</legend>
        <p className="text-xs text-muted-foreground">
          Printed on the report cover and in the distribution list, so the recipient of a
          delivered PDF is recorded with it.
        </p>
        <ContactRows contacts={contacts} onChange={setContacts} />
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="prefix">Finding reference prefix</Label>
        <Input
          id="prefix"
          name="prefix"
          maxLength={8}
          placeholder={primary ? REF_PREFIX_BY_ACTIVITY[primary] : 'F'}
          className="w-32 font-mono"
        />
        <p className="text-xs text-muted-foreground">
          Findings are numbered {primary ? REF_PREFIX_BY_ACTIVITY[primary] : 'F'}-001, -002,
          … and references are never reused, even after a delete.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
        Create project
      </Button>
    </form>
  );
}
