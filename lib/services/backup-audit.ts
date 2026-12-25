import { db as defaultDb, type Database } from '@/db/client';
import { writeAudit } from '@/lib/audit';
import type { BundleSummary } from '@/lib/backup/bundle';

/**
 * Records that a backup left the machine. An export copies every finding and every
 * evidence file into one portable archive, which is exactly the event an assessor may
 * later need to account for — so it is audited like a report export.
 *
 * The entity is the project for a single-project bundle, and a zero UUID for an
 * install-wide one, because `audit_log.entity_id` is `not null` and an install has no row
 * of its own to point at.
 */
const INSTALL_ENTITY_ID = '00000000-0000-0000-0000-000000000000';

export async function markBackupExported(
  input: { assessmentId: string | null; summary: BundleSummary },
  db: Database = defaultDb,
): Promise<void> {
  await writeAudit(db, [
    {
      entityType: 'assessment',
      entityId: input.assessmentId ?? INSTALL_ENTITY_ID,
      action: 'EXPORT',
      field: 'backup',
      newValue: {
        scope: input.summary.scope,
        projects: input.summary.projects,
        findings: input.summary.findings,
        evidence: input.summary.evidence,
      },
    },
  ]);
}
