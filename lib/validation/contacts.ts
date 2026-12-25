import { z } from 'zod';

export const CLIENT_CONTACT_ROLES = [
  'PRIMARY',
  'TECHNICAL',
  'SECURITY',
  'EXECUTIVE',
  'PROCUREMENT',
  'OTHER',
] as const;

export type ClientContactRole = (typeof CLIENT_CONTACT_ROLES)[number];

export const CLIENT_CONTACT_ROLE_LABELS: Record<ClientContactRole, string> = {
  PRIMARY: 'Primary contact',
  TECHNICAL: 'Technical contact',
  SECURITY: 'Security contact',
  EXECUTIVE: 'Executive sponsor',
  PROCUREMENT: 'Procurement',
  OTHER: 'Contact',
};

/**
 * Who the report is for. Recorded on the project rather than the report so that every
 * report version carries the same distribution list, and so a delivered PDF can be
 * traced to the people who received it.
 */
export const clientContactSchema = z.object({
  name: z.string().trim().min(1).max(200),
  role: z.enum(CLIENT_CONTACT_ROLES).default('PRIMARY'),
  jobTitle: z.string().trim().max(200).optional(),
  /** Optional: a procurement contact may be a name and phone number only. */
  email: z.string().trim().max(320).email('Enter a valid email address').optional(),
  phone: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const clientContactsSchema = z
  .array(clientContactSchema)
  .max(20)
  .refine(
    (contacts) => contacts.filter((contact) => contact.role === 'PRIMARY').length <= 1,
    'Only one contact can be marked as the primary contact',
  );

export type ClientContact = z.infer<typeof clientContactSchema>;

/** The contact a report is addressed to, if one is designated. */
export function primaryContact(contacts: ClientContact[]): ClientContact | undefined {
  return contacts.find((contact) => contact.role === 'PRIMARY') ?? contacts[0];
}

/** Single-line rendering used on the cover page and in export tables. */
export function formatContact(contact: ClientContact): string {
  const parts = [contact.name];
  if (contact.jobTitle) parts.push(contact.jobTitle);
  const reach = [contact.email, contact.phone].filter(Boolean).join(' · ');
  if (reach) parts.push(reach);
  return parts.join(' — ');
}
