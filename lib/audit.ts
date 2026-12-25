import { auditLog, type AuditAction, type NewAuditEntry } from '@/db/schema';
import { getEnv } from '@/lib/env';
import type { Database } from '@/db/client';

/** Transaction-capable subset of the Drizzle client. */
type Executor = Pick<Database, 'insert'>;

export function actor(): string {
  return getEnv().ASSESSOR_NAME.trim() || 'local';
}

export interface AuditInput {
  entityType: 'assessment' | 'finding' | 'report' | 'template' | 'evidence';
  entityId: string;
  action: AuditAction;
  field?: string;
  oldValue?: unknown;
  newValue?: unknown;
}

/**
 * Append audit rows. Called inside the same transaction as the mutation so the trail
 * cannot drift from the data it describes.
 */
export async function writeAudit(tx: Executor, entries: AuditInput[]): Promise<void> {
  if (entries.length === 0) return;
  const rows: NewAuditEntry[] = entries.map((entry) => ({
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    field: entry.field ?? null,
    oldValue: entry.oldValue === undefined ? null : entry.oldValue,
    newValue: entry.newValue === undefined ? null : entry.newValue,
    actor: actor(),
  }));
  await tx.insert(auditLog).values(rows);
}

/**
 * Diffs the fields worth an audit entry. Markdown bodies are excluded deliberately:
 * they change on every autosave, and logging them would bury the severity and status
 * changes that a report reviewer actually needs to see.
 */
const AUDITED_FIELDS = [
  'severity',
  'status',
  'title',
  'type',
  'cvssVector',
  'owner',
  'retestOutcome',
  'deletedAt',
] as const;

export function diffAudited<T extends Record<string, unknown>>(
  entityType: AuditInput['entityType'],
  entityId: string,
  before: T,
  after: Partial<T>,
): AuditInput[] {
  const entries: AuditInput[] = [];
  for (const field of AUDITED_FIELDS) {
    if (!(field in after)) continue;
    const next = after[field as keyof T];
    const prev = before[field as keyof T];
    if (next === undefined || Object.is(prev, next)) continue;
    if (prev instanceof Date && next instanceof Date && prev.getTime() === next.getTime()) continue;
    entries.push({
      entityType,
      entityId,
      action: 'UPDATE',
      field,
      oldValue: prev ?? null,
      newValue: next ?? null,
    });
  }
  return entries;
}
