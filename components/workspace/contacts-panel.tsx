'use client';

import { useState, useTransition } from 'react';
import { Check, ChevronDown, ChevronRight, Loader2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ContactRows,
  fromClientContacts,
  toClientContacts,
  type ContactDraft,
} from '@/components/contacts/contact-editor';
import { updateAssessmentAction } from '@/lib/actions/assessments';
import { CLIENT_CONTACT_ROLE_LABELS, type ClientContact } from '@/lib/validation/contacts';

/**
 * Client contacts after creation. They were previously set once at creation and then
 * unchangeable, which does not survive contact with a real engagement — people leave,
 * and the distribution list on a delivered report has to be right.
 */
export function ContactsPanel({
  assessmentId,
  contacts,
  readOnly = false,
}: {
  assessmentId: string;
  contacts: ClientContact[];
  readOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [drafts, setDrafts] = useState<ContactDraft[]>(() => fromClientContacts(contacts));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateAssessmentAction({
        id: assessmentId,
        clientContacts: toClientContacts(drafts),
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
    <section className="rounded-lg border bg-card" aria-labelledby="contacts-heading">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium"
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <Users className="size-4" />
        <span id="contacts-heading">Client contacts</span>
        <span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
          {contacts.length === 0
            ? 'None recorded — the report cover has nobody to address'
            : contacts
                .map((contact) => `${contact.name} (${CLIENT_CONTACT_ROLE_LABELS[contact.role]})`)
                .join(', ')}
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t px-4 py-3">
          <p className="text-xs text-muted-foreground">
            Printed on the report cover and in the distribution list. Changes apply to every
            report for this project, including ones already issued.
          </p>
          <ContactRows contacts={drafts} onChange={setDrafts} disabled={readOnly || pending} />
          {!readOnly && (
            <div className="flex items-center gap-3">
              <Button size="sm" variant="secondary" onClick={save} disabled={pending}>
                {pending ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : saved ? (
                  <Check className="mr-1.5 size-3.5 text-emerald-600" />
                ) : null}
                {saved ? 'Saved' : 'Save contacts'}
              </Button>
              {error && (
                <span role="alert" className="text-xs text-destructive">
                  {error}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
