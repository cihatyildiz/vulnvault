'use client';

import { Plus, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { CLIENT_CONTACT_ROLES, type ClientContact, type ClientContactRole } from '@/lib/validation/contacts';

/**
 * Editable form of a contact. Every field is a string, including optional ones, because
 * a half-typed row must survive a re-render — `undefined` would remount the input.
 */
export interface ContactDraft {
  name: string;
  role: ClientContactRole;
  jobTitle: string;
  email: string;
  phone: string;
}

export const EMPTY_CONTACT: ContactDraft = {
  name: '',
  role: 'PRIMARY',
  jobTitle: '',
  email: '',
  phone: '',
};

export function fromClientContacts(contacts: ClientContact[]): ContactDraft[] {
  if (contacts.length === 0) return [{ ...EMPTY_CONTACT }];
  return contacts.map((contact) => ({
    name: contact.name,
    role: contact.role,
    jobTitle: contact.jobTitle ?? '',
    email: contact.email ?? '',
    phone: contact.phone ?? '',
  }));
}

/** Drops unnamed rows and empty optional fields, so a blank row is not persisted. */
export function toClientContacts(drafts: ContactDraft[]): ClientContact[] {
  return drafts
    .filter((draft) => draft.name.trim())
    .map((draft) => ({
      name: draft.name.trim(),
      role: draft.role,
      jobTitle: draft.jobTitle.trim() || undefined,
      email: draft.email.trim() || undefined,
      phone: draft.phone.trim() || undefined,
    }));
}

/**
 * The contact rows, shared by project creation and the project page's contacts panel.
 * Written once because the two used to drift — creation collected a job title the edit
 * path could not change.
 */
export function ContactRows({
  contacts,
  onChange,
  disabled,
}: {
  contacts: ContactDraft[];
  onChange: (next: ContactDraft[]) => void;
  disabled?: boolean;
}) {
  function patch(index: number, changes: Partial<ContactDraft>) {
    onChange(contacts.map((contact, i) => (i === index ? { ...contact, ...changes } : contact)));
  }

  return (
    <div className="space-y-2">
      {contacts.map((contact, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <Input
            className="w-40"
            aria-label={`Contact ${index + 1} name`}
            placeholder="Name"
            value={contact.name}
            disabled={disabled}
            onChange={(event) => patch(index, { name: event.target.value })}
          />
          <EnumSelect
            aria-label={`Contact ${index + 1} role`}
            className="h-9 w-40"
            value={contact.role}
            options={CLIENT_CONTACT_ROLES}
            disabled={disabled}
            onChange={(role) => patch(index, { role })}
          />
          <Input
            className="w-36"
            aria-label={`Contact ${index + 1} job title`}
            placeholder="Job title"
            value={contact.jobTitle}
            disabled={disabled}
            onChange={(event) => patch(index, { jobTitle: event.target.value })}
          />
          <Input
            className="w-52"
            type="email"
            aria-label={`Contact ${index + 1} email`}
            placeholder="email@client.example"
            value={contact.email}
            disabled={disabled}
            onChange={(event) => patch(index, { email: event.target.value })}
          />
          <Input
            className="w-36"
            aria-label={`Contact ${index + 1} phone`}
            placeholder="Phone"
            value={contact.phone}
            disabled={disabled}
            onChange={(event) => patch(index, { phone: event.target.value })}
          />
          {contacts.length > 1 && (
            <button
              type="button"
              aria-label={`Remove contact ${index + 1}`}
              className="rounded border p-1.5 hover:bg-accent"
              disabled={disabled}
              onClick={() => onChange(contacts.filter((_, i) => i !== index))}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="flex items-center gap-1.5 rounded border border-dashed px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent"
        disabled={disabled}
        onClick={() => onChange([...contacts, { ...EMPTY_CONTACT, role: 'TECHNICAL' }])}
      >
        <Plus className="size-3.5" />
        Add contact
      </button>
    </div>
  );
}
