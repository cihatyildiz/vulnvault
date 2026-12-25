import { unlink } from 'node:fs/promises';
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { db as defaultDb, type Database } from '@/db/client';
import {
  assessments,
  auditLog,
  evidenceAttachments,
  findings,
  purgeLog,
  reports,
  vulnerabilityTemplates,
  type Assessment,
  type PurgeRecord,
} from '@/db/schema';
import { actor, writeAudit } from '@/lib/audit';
import { UserFacingError } from '@/lib/errors';
import { resolveStoredPath } from '@/lib/uploads';
import {
  purgeAssessmentSchema,
  retentionState,
  setRetentionSchema,
  todayIso,
  type PurgeAssessmentInput,
  type RetentionState,
  type SetRetentionInput,
} from '@/lib/validation/retention';
import { AssessmentNotFound } from './assessments';

export { retentionState, todayIso, type RetentionState };

/*
 * Retention: the contractual deletion date on a project, and purge — the one hard delete
 * in the application. Everything else in VulnVault soft-deletes, because losing a
 * finding by accident is worse than keeping it; purge exists because keeping client data
 * past the date the contract allows is worse still.
 */

export async function setRetention(
  input: SetRetentionInput,
  db: Database = defaultDb,
): Promise<Assessment> {
  const data = setRetentionSchema.parse(input);
  return db.transaction(async (tx) => {
    // Deliberately no archived/deleted guard: the date is normally set on a closed project.
    const existing = await tx.query.assessments.findFirst({
      where: eq(assessments.id, data.assessmentId),
    });
    if (!existing) throw new AssessmentNotFound(data.assessmentId);

    const [row] = await tx
      .update(assessments)
      .set({ retentionUntil: data.retentionUntil, retentionNote: data.retentionNote })
      .where(eq(assessments.id, data.assessmentId))
      .returning();
    if (!row) throw new AssessmentNotFound(data.assessmentId);

    await writeAudit(tx, [
      {
        entityType: 'assessment',
        entityId: row.id,
        action: 'UPDATE',
        field: 'retentionUntil',
        oldValue: existing.retentionUntil,
        newValue: data.retentionUntil,
      },
    ]);
    return row;
  });
}

/** Purge is for closed engagements only: archived, or already removed from the app. */
function purgeEligibility(row: Pick<Assessment, 'archivedAt' | 'deletedAt'>): string | null {
  if (row.archivedAt || row.deletedAt) return null;
  return 'Archive the project first. Permanent deletion is for engagements that are closed.';
}

/** `inArray` with an empty list is a SQL error, and an empty set of ids matches nothing. */
function within(column: PgColumn, ids: string[]): SQL {
  return ids.length > 0 ? inArray(column, ids) : sql`false`;
}

interface OwnedRows {
  findingIds: string[];
  reportIds: string[];
  evidence: { id: string; storedPath: string }[];
}

/** Everything hanging off a project, including soft-deleted rows — purge means all of it. */
async function ownedRows(assessmentId: string, db: Database): Promise<OwnedRows> {
  const findingRows = await db
    .select({ id: findings.id })
    .from(findings)
    .where(eq(findings.assessmentId, assessmentId));
  const findingIds = findingRows.map((row) => row.id);

  const [reportRows, evidence] = await Promise.all([
    db.select({ id: reports.id }).from(reports).where(eq(reports.assessmentId, assessmentId)),
    db
      .select({ id: evidenceAttachments.id, storedPath: evidenceAttachments.storedPath })
      .from(evidenceAttachments)
      .where(
        or(
          eq(evidenceAttachments.assessmentId, assessmentId),
          within(evidenceAttachments.findingId, findingIds),
        ),
      ),
  ]);

  return { findingIds, reportIds: reportRows.map((row) => row.id), evidence };
}

export interface PurgePreview {
  assessment: Pick<
    Assessment,
    'id' | 'title' | 'clientOrProjectName' | 'status' | 'archivedAt' | 'deletedAt' | 'retentionUntil'
  >;
  /** Null when the purge may proceed; otherwise the reason it is refused. */
  refusal: string | null;
  counts: { findings: number; evidence: number; reports: number };
  /**
   * Knowledge-base templates created from this project's findings. They are the
   * assessor's own material and are kept, but they were written from client findings,
   * so the assessor is shown them before confirming.
   */
  templatesKept: { id: string; title: string }[];
}

export async function purgePreview(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<PurgePreview> {
  const row = await db.query.assessments.findFirst({ where: eq(assessments.id, assessmentId) });
  if (!row) throw new AssessmentNotFound(assessmentId);

  const owned = await ownedRows(assessmentId, db);
  const templatesKept = await db
    .select({ id: vulnerabilityTemplates.id, title: vulnerabilityTemplates.title })
    .from(vulnerabilityTemplates)
    .where(
      and(
        within(vulnerabilityTemplates.createdFromFindingId, owned.findingIds),
        isNull(vulnerabilityTemplates.deletedAt),
      ),
    );

  return {
    assessment: {
      id: row.id,
      title: row.title,
      clientOrProjectName: row.clientOrProjectName,
      status: row.status,
      archivedAt: row.archivedAt,
      deletedAt: row.deletedAt,
      retentionUntil: row.retentionUntil,
    },
    refusal: purgeEligibility(row),
    counts: {
      findings: owned.findingIds.length,
      evidence: owned.evidence.length,
      reports: owned.reportIds.length,
    },
    templatesKept,
  };
}

/**
 * Hard-deletes a project and everything it owns, then removes the evidence files.
 *
 * Order matters. The rows go first, in one transaction, so a failure leaves the project
 * intact rather than half-gone; the files go after the commit, so a file that cannot be
 * unlinked never leaves rows pointing at data that was supposed to be deleted. The purge
 * record is written inside the transaction and then updated with the file outcome, so
 * even a crash between the two leaves proof that the rows were deleted.
 *
 * The audit trail for the deleted entities is removed too: it holds titles, owners and
 * retest notes — client data — and the purge record is the retained evidence of deletion.
 */
export async function purgeAssessment(
  input: PurgeAssessmentInput,
  db: Database = defaultDb,
): Promise<PurgeRecord> {
  const data = purgeAssessmentSchema.parse(input);

  const record = await db.transaction(async (tx) => {
    const row = await tx.query.assessments.findFirst({ where: eq(assessments.id, data.id) });
    if (!row) throw new AssessmentNotFound(data.id);

    const refusal = purgeEligibility(row);
    if (refusal) throw new PurgeRefused(refusal);
    if (data.confirmTitle !== row.title) {
      throw new PurgeRefused('The confirmation text does not match the project title.');
    }

    const owned = await ownedRows(data.id, tx);

    const auditRows = await tx
      .delete(auditLog)
      .where(
        or(
          and(eq(auditLog.entityType, 'assessment'), eq(auditLog.entityId, data.id)),
          and(eq(auditLog.entityType, 'finding'), within(auditLog.entityId, owned.findingIds)),
          and(eq(auditLog.entityType, 'report'), within(auditLog.entityId, owned.reportIds)),
          and(
            eq(auditLog.entityType, 'evidence'),
            within(
              auditLog.entityId,
              owned.evidence.map((item) => item.id),
            ),
          ),
        ),
      )
      .returning({ id: auditLog.id });

    // Templates saved from these findings stay; only the back-reference is cleared.
    await tx
      .update(vulnerabilityTemplates)
      .set({ createdFromFindingId: null })
      .where(within(vulnerabilityTemplates.createdFromFindingId, owned.findingIds));

    // Cascades: findings → evidence, finding assets, report findings; reports; scope
    // items; activities; variables.
    await tx.delete(assessments).where(eq(assessments.id, data.id));

    const [inserted] = await tx
      .insert(purgeLog)
      .values({
        assessmentId: row.id,
        title: row.title,
        clientOrProjectName: row.clientOrProjectName,
        retentionUntil: row.retentionUntil,
        reason: data.reason,
        actor: actor(),
        findingCount: owned.findingIds.length,
        evidenceCount: owned.evidence.length,
        reportCount: owned.reportIds.length,
        auditEntryCount: auditRows.length,
      })
      .returning();
    if (!inserted) throw new Error('Insert returned no purge record');

    return { inserted, paths: owned.evidence.map((item) => item.storedPath) };
  });

  let filesRemoved = 0;
  let filesMissing = 0;
  for (const storedPath of record.paths) {
    try {
      await unlink(resolveStoredPath(storedPath));
      filesRemoved += 1;
    } catch {
      // Already gone, or a path that fails containment — either way there is nothing
      // on disk under this name to delete.
      filesMissing += 1;
    }
  }

  const [final] = await db
    .update(purgeLog)
    .set({ filesRemoved, filesMissing })
    .where(eq(purgeLog.id, record.inserted.id))
    .returning();
  return final ?? { ...record.inserted, filesRemoved, filesMissing };
}

export interface RetentionRow {
  assessment: Assessment;
  state: RetentionState;
  /** Null when purge may proceed. */
  refusal: string | null;
  findingCount: number;
  evidenceCount: number;
}

const STATE_ORDER: Record<RetentionState, number> = {
  OVERDUE: 0,
  DUE_SOON: 1,
  SCHEDULED: 2,
  NONE: 3,
};

/**
 * Every project still stored — including soft-deleted ones, which are hidden from the
 * dashboard but hold exactly as much client data as the rest. Overdue first.
 */
export async function listRetention(
  db: Database = defaultDb,
  today = todayIso(),
): Promise<RetentionRow[]> {
  const [rows, findingCounts, evidenceCounts] = await Promise.all([
    db.select().from(assessments).orderBy(desc(assessments.updatedAt)),
    db
      .select({ assessmentId: findings.assessmentId, count: sql<number>`count(*)::int` })
      .from(findings)
      .groupBy(findings.assessmentId),
    // Evidence belongs to a finding or directly to the project; count both under the project.
    db.execute<{ assessment_id: string; count: number }>(sql`
      select coalesce(e.assessment_id, f.assessment_id) as assessment_id, count(*)::int as count
      from evidence_attachments e
      left join findings f on f.id = e.finding_id
      group by 1
    `),
  ]);

  const findingsBy = new Map(findingCounts.map((row) => [row.assessmentId, row.count]));
  const evidenceBy = new Map(evidenceCounts.rows.map((row) => [row.assessment_id, row.count]));

  return rows
    .map((assessment) => ({
      assessment,
      state: retentionState(assessment.retentionUntil, today),
      refusal: purgeEligibility(assessment),
      findingCount: findingsBy.get(assessment.id) ?? 0,
      evidenceCount: evidenceBy.get(assessment.id) ?? 0,
    }))
    .sort((a, b) => {
      const byState = STATE_ORDER[a.state] - STATE_ORDER[b.state];
      if (byState !== 0) return byState;
      const aDate = a.assessment.retentionUntil ?? '';
      const bDate = b.assessment.retentionUntil ?? '';
      if (aDate !== bDate) return aDate < bDate ? -1 : 1;
      return b.assessment.updatedAt.getTime() - a.assessment.updatedAt.getTime();
    });
}

export async function countOverdueRetention(
  db: Database = defaultDb,
  today = todayIso(),
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(assessments)
    .where(sql`${assessments.retentionUntil} < ${today}::date`);
  return row?.count ?? 0;
}

export async function listPurgeLog(db: Database = defaultDb): Promise<PurgeRecord[]> {
  return db.select().from(purgeLog).orderBy(desc(purgeLog.purgedAt));
}

export class PurgeRefused extends UserFacingError {
  constructor(message: string) {
    super(message);
    this.name = 'PurgeRefused';
  }
}
