import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { db as defaultDb, type Database } from '@/db/client';
import {
  assessmentActivities,
  assessmentScopeItems,
  assessments,
  findings,
  reports,
  type Assessment,
  type AssessmentActivity,
  type ScopeItem,
} from '@/db/schema';
import type { AssessmentType } from '@/db/schema/enums';
import { diffAudited, writeAudit } from '@/lib/audit';
import { UserFacingError } from '@/lib/errors';
import { SEVERITY_ORDER } from '@/lib/severity';
import { stripUndefined } from '@/lib/utils';
import {
  createAssessmentSchema,
  scopeItemSchema,
  updateAssessmentSchema,
  type CreateAssessmentInput,
  type ScopeItemInput,
  type UpdateAssessmentInput,
} from '@/lib/validation/assessment';

/*
 * Projects (`assessments` in the schema — the UI calls them projects).
 *
 * Owns the lifecycle: creation with a selected scope, the status progression, archiving,
 * and the grouped queries behind the dashboard. `getProjectBoard` is deliberately a fixed
 * number of GROUP BY queries rather than one per card, so the dashboard cost does not grow
 * with the portfolio.
 */

export async function createAssessment(
  input: CreateAssessmentInput,
  db: Database = defaultDb,
): Promise<Assessment> {
  const data = createAssessmentSchema.parse(input);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(assessments)
      .values({
        title: data.title,
        clientOrProjectName: data.clientOrProjectName,
        type: data.type,
        status: data.status,
        leadAssessor: data.leadAssessor,
        startDate: data.startDate ?? null,
        endDate: data.endDate ?? null,
        methodologySummary: data.methodologySummary ?? null,
        scopeSummary: data.scopeSummary ?? null,
        clientContacts: data.clientContacts,
        findingRefPrefix: data.findingRefPrefix,
      })
      .returning();

    if (!row) throw new Error('Insert returned no assessment row');

    // Scope defaults to just the primary type when the caller selected nothing else.
    const activities = [...new Set(data.activityTypes ?? [data.type])];
    await tx.insert(assessmentActivities).values(
      activities.map((type, index) => ({
        assessmentId: row.id,
        type,
        sortOrder: index,
      })),
    );

    await writeAudit(tx, [
      {
        entityType: 'assessment',
        entityId: row.id,
        action: 'CREATE',
        newValue: { title: row.title, activities },
      },
    ]);
    return row;
  });
}

export async function updateAssessment(
  input: UpdateAssessmentInput,
  db: Database = defaultDb,
): Promise<Assessment> {
  const { id, ...rest } = updateAssessmentSchema.parse(input);

  return db.transaction(async (tx) => {
    const existing = await tx.query.assessments.findFirst({
      where: and(eq(assessments.id, id), isNull(assessments.deletedAt)),
    });
    if (!existing) throw new AssessmentNotFound(id);

    const patch = stripUndefined(rest);
    if (Object.keys(patch).length === 0) return existing;

    const [row] = await tx
      .update(assessments)
      .set(patch)
      .where(eq(assessments.id, id))
      .returning();
    if (!row) throw new AssessmentNotFound(id);

    await writeAudit(tx, diffAudited('assessment', id, existing, patch));
    return row;
  });
}

export async function softDeleteAssessment(
  id: string,
  db: Database = defaultDb,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(assessments)
      .set({ deletedAt: new Date() })
      .where(and(eq(assessments.id, id), isNull(assessments.deletedAt)))
      .returning({ id: assessments.id });
    if (!row) throw new AssessmentNotFound(id);
    await writeAudit(tx, [{ entityType: 'assessment', entityId: id, action: 'DELETE' }]);
  });
}

export async function restoreAssessment(id: string, db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(assessments)
      .set({ deletedAt: null })
      .where(eq(assessments.id, id))
      .returning({ id: assessments.id });
    if (!row) throw new AssessmentNotFound(id);
    await writeAudit(tx, [{ entityType: 'assessment', entityId: id, action: 'RESTORE' }]);
  });
}

export async function getAssessment(
  id: string,
  db: Database = defaultDb,
): Promise<
  | (Assessment & {
      scopeItems: ScopeItem[];
      activities: AssessmentActivity[];
    })
  | null
> {
  const row = await db.query.assessments.findFirst({
    where: and(eq(assessments.id, id), isNull(assessments.deletedAt)),
    with: {
      scopeItems: { orderBy: (t, { asc }) => [asc(t.sortOrder), asc(t.createdAt)] },
      activities: { orderBy: (t, { asc }) => [asc(t.sortOrder)] },
    },
  });
  return row ?? null;
}

/**
 * Active projects — everything not archived. Archiving is a lifecycle state meaning the
 * work is finished and the report delivered, so those projects are deliberately kept out
 * of the working list rather than mixed into it.
 */
export async function listAssessments(db: Database = defaultDb): Promise<Assessment[]> {
  return db
    .select()
    .from(assessments)
    .where(and(isNull(assessments.deletedAt), isNull(assessments.archivedAt)))
    .orderBy(desc(assessments.updatedAt));
}

export async function listArchivedAssessments(
  db: Database = defaultDb,
): Promise<Assessment[]> {
  return db
    .select()
    .from(assessments)
    .where(and(isNull(assessments.deletedAt), isNotNull(assessments.archivedAt)))
    .orderBy(desc(assessments.archivedAt));
}

/**
 * Archive: the engagement is over, the report has been delivered, and nothing further
 * will be recorded. Findings become read-only and the project leaves the active list and
 * the dashboard rollups, but its reports stay fully viewable and exportable — that is
 * the deliverable.
 */
export async function archiveAssessment(id: string, db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(assessments)
      .set({ status: 'ARCHIVED', archivedAt: new Date() })
      .where(
        and(
          eq(assessments.id, id),
          isNull(assessments.deletedAt),
          isNull(assessments.archivedAt),
        ),
      )
      .returning({ id: assessments.id });
    if (!row) throw new AssessmentNotFound(id);
    await writeAudit(tx, [
      { entityType: 'assessment', entityId: id, action: 'UPDATE', field: 'archivedAt', newValue: 'ARCHIVED' },
    ]);
  });
}

/** Reopen an archived project — returns it to COMPLETED and to the active list. */
export async function unarchiveAssessment(id: string, db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(assessments)
      .set({ status: 'COMPLETED', archivedAt: null })
      .where(and(eq(assessments.id, id), isNotNull(assessments.archivedAt)))
      .returning({ id: assessments.id });
    if (!row) throw new AssessmentNotFound(id);
    await writeAudit(tx, [
      { entityType: 'assessment', entityId: id, action: 'UPDATE', field: 'archivedAt', newValue: null },
    ]);
  });
}

/** True when the project is archived and therefore closed to further edits. */
export async function isArchived(id: string, db: Database = defaultDb): Promise<boolean> {
  const row = await db.query.assessments.findFirst({
    where: eq(assessments.id, id),
    columns: { archivedAt: true },
  });
  return Boolean(row?.archivedAt);
}

export class AssessmentArchived extends UserFacingError {
  constructor(readonly id: string) {
    super('This project is archived. Reopen it before making changes.');
    this.name = 'AssessmentArchived';
  }
}

export interface SeverityCount {
  severity: (typeof SEVERITY_ORDER)[number];
  count: number;
}

export interface ProjectFindingStats {
  total: number;
  open: number;
  resolved: number;
  awaitingRetest: number;
  severityCounts: SeverityCount[];
}

export interface ProjectCard {
  assessment: Assessment;
  activities: AssessmentType[];
  stats: ProjectFindingStats;
  latestReport: { id: string; version: string; status: string } | null;
}

export interface ProjectBoard {
  cards: ProjectCard[];
  activeCount: number;
  archivedCount: number;
  /** Portfolio totals across the listed projects. */
  totals: ProjectFindingStats;
}

function emptyStats(): ProjectFindingStats {
  return {
    total: 0,
    open: 0,
    resolved: 0,
    awaitingRetest: 0,
    severityCounts: SEVERITY_ORDER.map((severity) => ({ severity, count: 0 })),
  };
}

/**
 * Everything the dashboard needs to render a project card: findings by severity, the
 * open/resolved split, the retest queue, the selected scope and the latest report.
 *
 * Deliberately a fixed number of grouped queries rather than one per project — the
 * previous version issued an `awaitingRetestCount` per row, which grows with the
 * portfolio for information that a single GROUP BY already returns.
 */
export async function getProjectBoard(
  options: { archived?: boolean } = {},
  db: Database = defaultDb,
): Promise<ProjectBoard> {
  const [listed, counts] = await Promise.all([
    options.archived ? listArchivedAssessments(db) : listAssessments(db),
    db
      .select({
        active: sql<number>`count(*) filter (where ${assessments.archivedAt} is null)::int`,
        archived: sql<number>`count(*) filter (where ${assessments.archivedAt} is not null)::int`,
      })
      .from(assessments)
      .where(isNull(assessments.deletedAt)),
  ]);

  const ids = listed.map((row) => row.id);
  if (ids.length === 0) {
    return {
      cards: [],
      activeCount: counts[0]?.active ?? 0,
      archivedCount: counts[0]?.archived ?? 0,
      totals: emptyStats(),
    };
  }

  const [bySeverity, byStatus, activityRows, reportRows] = await Promise.all([
    db
      .select({
        assessmentId: findings.assessmentId,
        severity: findings.severity,
        count: sql<number>`count(*)::int`,
      })
      .from(findings)
      .where(and(inArray(findings.assessmentId, ids), isNull(findings.deletedAt)))
      .groupBy(findings.assessmentId, findings.severity),
    db
      .select({
        assessmentId: findings.assessmentId,
        total: sql<number>`count(*)::int`,
        open: sql<number>`count(*) filter (where ${findings.status} in ('DRAFT','CONFIRMED'))::int`,
        resolved: sql<number>`count(*) filter (where ${findings.status} in ('REMEDIATED','ACCEPTED_RISK','FALSE_POSITIVE'))::int`,
        awaitingRetest: sql<number>`count(*) filter (where ${findings.status} = 'REMEDIATED' and ${findings.retestOutcome} = 'NOT_RETESTED')::int`,
      })
      .from(findings)
      .where(and(inArray(findings.assessmentId, ids), isNull(findings.deletedAt)))
      .groupBy(findings.assessmentId),
    db
      .select({
        assessmentId: assessmentActivities.assessmentId,
        type: assessmentActivities.type,
      })
      .from(assessmentActivities)
      .where(inArray(assessmentActivities.assessmentId, ids))
      .orderBy(asc(assessmentActivities.sortOrder)),
    // One row per project: the most recently touched report.
    db
      .selectDistinctOn([reports.assessmentId], {
        assessmentId: reports.assessmentId,
        id: reports.id,
        version: reports.version,
        status: reports.status,
      })
      .from(reports)
      .where(and(inArray(reports.assessmentId, ids), isNull(reports.deletedAt)))
      .orderBy(asc(reports.assessmentId), desc(reports.updatedAt)),
  ]);

  const severityByProject = new Map<string, Map<string, number>>();
  for (const row of bySeverity) {
    const inner = severityByProject.get(row.assessmentId) ?? new Map<string, number>();
    inner.set(row.severity, row.count);
    severityByProject.set(row.assessmentId, inner);
  }

  const statusByProject = new Map(byStatus.map((row) => [row.assessmentId, row]));
  const activitiesByProject = new Map<string, AssessmentType[]>();
  for (const row of activityRows) {
    activitiesByProject.set(row.assessmentId, [
      ...(activitiesByProject.get(row.assessmentId) ?? []),
      row.type,
    ]);
  }
  const reportByProject = new Map(reportRows.map((row) => [row.assessmentId, row]));

  const totals = emptyStats();

  const cards = listed.map((assessment) => {
    const severityMap = severityByProject.get(assessment.id);
    const statusRow = statusByProject.get(assessment.id);
    const stats: ProjectFindingStats = {
      total: statusRow?.total ?? 0,
      open: statusRow?.open ?? 0,
      resolved: statusRow?.resolved ?? 0,
      awaitingRetest: statusRow?.awaitingRetest ?? 0,
      severityCounts: SEVERITY_ORDER.map((severity) => ({
        severity,
        count: severityMap?.get(severity) ?? 0,
      })),
    };

    totals.total += stats.total;
    totals.open += stats.open;
    totals.resolved += stats.resolved;
    totals.awaitingRetest += stats.awaitingRetest;
    for (const [index, row] of stats.severityCounts.entries()) {
      const bucket = totals.severityCounts[index];
      if (bucket) bucket.count += row.count;
    }

    const report = reportByProject.get(assessment.id);
    return {
      assessment,
      activities: activitiesByProject.get(assessment.id) ?? [],
      stats,
      latestReport: report
        ? { id: report.id, version: report.version, status: report.status }
        : null,
    };
  });

  return {
    cards,
    activeCount: counts[0]?.active ?? 0,
    archivedCount: counts[0]?.archived ?? 0,
    totals,
  };
}

export async function addScopeItem(
  input: ScopeItemInput,
  db: Database = defaultDb,
): Promise<ScopeItem> {
  const data = scopeItemSchema.parse(input);
  const [row] = await db
    .insert(assessmentScopeItems)
    .values({
      assessmentId: data.assessmentId,
      asset: data.asset,
      kind: data.kind ?? null,
      inScope: data.inScope,
      notes: data.notes ?? null,
      sortOrder: data.sortOrder,
    })
    .returning();
  if (!row) throw new Error('Insert returned no scope item row');
  return row;
}

export class AssessmentNotFound extends Error {
  constructor(readonly id: string) {
    super(`Assessment ${id} not found`);
    this.name = 'AssessmentNotFound';
  }
}
