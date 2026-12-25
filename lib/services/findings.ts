import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { db as defaultDb, type Database } from '@/db/client';
import {
  assessmentActivities,
  assessments,
  findingAssets,
  findings,
  type EvidenceAttachment,
  type Finding,
} from '@/db/schema';
import type { AssessmentType } from '@/db/schema/enums';
import { diffAudited, writeAudit } from '@/lib/audit';
import { UserFacingError } from '@/lib/errors';
import { deriveSeverity, type DerivedSeverity } from '@/lib/severity';
import { stripUndefined } from '@/lib/utils';
import { AssessmentArchived } from './assessments';
import {
  createFindingSchema,
  findingFilterSchema,
  reorderFindingsSchema,
  retestFindingSchema,
  updateFindingSchema,
  type CreateFindingInput,
  type FindingFilter,
  type RetestFindingInput,
  type UpdateFindingInput,
} from '@/lib/validation/finding';
import {
  emptyCustomFields,
  parseCustomFieldsSafe,
  shapeForActivity,
  type FindingCustomFields,
} from '@/lib/validation/custom-fields';

/*
 * Findings: the core write path of the application.
 *
 * Every mutation here re-derives severity rather than patching it, because severity,
 * CVSS and the threat matrix are interdependent — see `lib/severity.ts`. References are
 * minted from a counter on the parent project and never reused. An archived project is
 * refused server-side, not merely hidden in the UI.
 */

/** Threat-model findings derive severity from the risk matrix instead of CVSS. */
function threatInputFrom(customFields: FindingCustomFields | undefined) {
  return customFields?.kind === 'THREAT_MODEL'
    ? { likelihood: customFields.likelihood, impact: customFields.impactRating }
    : null;
}

export async function createFinding(
  input: CreateFindingInput,
  db: Database = defaultDb,
): Promise<Finding> {
  const data = createFindingSchema.parse(input);

  return db.transaction(async (tx) => {
    /**
     * Mint the ref by incrementing a counter on the parent row and returning the new
     * value. This is atomic under concurrency and, unlike `max(ref) + 1`, does not scan
     * the findings table or ever reuse a ref after a delete.
     */
    const [parent] = await tx
      .update(assessments)
      .set({ findingRefCounter: sql`${assessments.findingRefCounter} + 1` })
      .where(and(eq(assessments.id, data.assessmentId), isNull(assessments.deletedAt)))
      .returning({
        type: assessments.type,
        prefix: assessments.findingRefPrefix,
        counter: assessments.findingRefCounter,
        archivedAt: assessments.archivedAt,
      });

    if (!parent) throw new FindingParentMissing(data.assessmentId);
    // An archived project is closed: the report has been delivered and nothing further
    // is recorded against it.
    if (parent.archivedAt) throw new AssessmentArchived(data.assessmentId);

    const type = data.type ?? parent.type;

    // A finding must belong to an activity the project actually selected, or the report
    // renderer has no section for it and its custom-field shape matches nothing.
    const selected = await tx
      .select({ type: assessmentActivities.type })
      .from(assessmentActivities)
      .where(eq(assessmentActivities.assessmentId, data.assessmentId));
    const allowed = selected.map((row) => row.type);
    if (allowed.length > 0 && !allowed.includes(type)) {
      throw new FindingTypeOutOfScope(type, allowed);
    }

    const customFields = data.customFields ?? emptyCustomFields(type);
    const expectedShape = shapeForActivity(type);
    if (customFields.kind !== expectedShape) {
      throw new CustomFieldsTypeMismatch(expectedShape, customFields.kind);
    }

    const severity = deriveSeverity({
      chosen: data.severity,
      cvssVector: data.cvssVector,
      threat: threatInputFrom(customFields),
      overrideReason: data.severityOverrideReason,
    });

    const [row] = await tx
      .insert(findings)
      .values({
        assessmentId: data.assessmentId,
        ref: `${parent.prefix}-${String(parent.counter).padStart(3, '0')}`,
        type,
        title: data.title,
        status: data.status,
        owner: data.owner ?? null,
        description: data.description,
        impact: data.impact,
        remediation: data.remediation,
        cweId: data.cweId ?? null,
        references: data.references,
        customFields,
        sourceTemplateId: data.sourceTemplateId ?? null,
        discoveredAt: new Date(),
        ...severityColumns(severity),
      })
      .returning();

    if (!row) throw new Error('Insert returned no finding row');

    if (data.scopeItemIds.length > 0) {
      await tx
        .insert(findingAssets)
        .values(data.scopeItemIds.map((scopeItemId) => ({ findingId: row.id, scopeItemId })))
        .onConflictDoNothing();
    }

    await writeAudit(tx, [
      {
        entityType: 'finding',
        entityId: row.id,
        action: 'CREATE',
        newValue: { ref: row.ref, severity: row.severity, title: row.title },
      },
    ]);

    return row;
  });
}

export async function updateFinding(
  input: UpdateFindingInput,
  db: Database = defaultDb,
): Promise<Finding> {
  const { id, scopeItemIds, ...rest } = updateFindingSchema.parse(input);

  return db.transaction(async (tx) => {
    // One query for the finding and its project's archive state — autosave runs often,
    // so this must not become a second round trip.
    const [joined] = await tx
      .select({ finding: findings, archivedAt: assessments.archivedAt })
      .from(findings)
      .innerJoin(assessments, eq(findings.assessmentId, assessments.id))
      .where(and(eq(findings.id, id), isNull(findings.deletedAt)))
      .limit(1);
    if (!joined) throw new FindingNotFound(id);
    if (joined.archivedAt) throw new AssessmentArchived(joined.finding.assessmentId);
    const existing = joined.finding;

    const patch = stripUndefined(rest);

    /*
     * Re-typing. The target type must be one the project selected, or the finding would
     * have no report section and a custom-field shape matching nothing. When the shape
     * changes, the attributes are replaced with the new shape's zero value: the two sets
     * have no fields in common, so carrying anything over would produce a payload that
     * validates as the new shape while describing the old one.
     */
    const type = patch.type ?? existing.type;
    if (patch.type && patch.type !== existing.type) {
      const selected = await tx
        .select({ type: assessmentActivities.type })
        .from(assessmentActivities)
        .where(eq(assessmentActivities.assessmentId, existing.assessmentId));
      const allowed = selected.map((row) => row.type);
      if (allowed.length > 0 && !allowed.includes(patch.type)) {
        throw new FindingTypeOutOfScope(patch.type, allowed);
      }
    }

    const expectedShape = shapeForActivity(type);
    if (patch.customFields && patch.customFields.kind !== expectedShape) {
      throw new CustomFieldsTypeMismatch(expectedShape, patch.customFields.kind);
    }

    const carried = parseCustomFieldsSafe(existing.type, existing.customFields).data;
    const customFields =
      patch.customFields ??
      (carried.kind === expectedShape ? carried : emptyCustomFields(type));
    // A shape change is a content change even when the caller sent no customFields.
    if (customFields !== carried && !patch.customFields) {
      patch.customFields = customFields;
    }

    // Severity, CVSS and the threat matrix are interdependent, so any change to one
    // re-derives all of them from the merged state rather than patching in isolation.
    const touchesSeverity =
      'severity' in patch ||
      'cvssVector' in patch ||
      'customFields' in patch ||
      'severityOverrideReason' in patch;

    const severity = touchesSeverity
      ? deriveSeverity({
          chosen: patch.severity ?? existing.severity,
          cvssVector: 'cvssVector' in patch ? patch.cvssVector : existing.cvssVector,
          threat: threatInputFrom(customFields),
          overrideReason:
            'severityOverrideReason' in patch
              ? patch.severityOverrideReason
              : existing.severityOverrideReason,
        })
      : null;

    const remediatedAt =
      patch.status === 'REMEDIATED' && !existing.remediatedAt
        ? new Date()
        : (patch.remediatedAt ?? undefined);

    const [row] = await tx
      .update(findings)
      .set({
        ...patch,
        customFields,
        ...(severity ? severityColumns(severity) : {}),
        ...(remediatedAt !== undefined ? { remediatedAt } : {}),
      })
      .where(eq(findings.id, id))
      .returning();
    if (!row) throw new FindingNotFound(id);

    if (scopeItemIds) {
      await tx.delete(findingAssets).where(eq(findingAssets.findingId, id));
      if (scopeItemIds.length > 0) {
        await tx
          .insert(findingAssets)
          .values(scopeItemIds.map((scopeItemId) => ({ findingId: id, scopeItemId })))
          .onConflictDoNothing();
      }
    }

    await writeAudit(tx, diffAudited('finding', id, existing, { ...patch, ...(severity ?? {}) }));
    return row;
  });
}

export async function retestFinding(
  input: RetestFindingInput,
  db: Database = defaultDb,
): Promise<Finding> {
  const data = retestFindingSchema.parse(input);
  return db.transaction(async (tx) => {
    const existing = await tx.query.findings.findFirst({
      where: and(eq(findings.id, data.id), isNull(findings.deletedAt)),
    });
    if (!existing) throw new FindingNotFound(data.id);

    const [row] = await tx
      .update(findings)
      .set({
        retestOutcome: data.retestOutcome,
        retestAt: data.retestAt ?? new Date(),
        retestNotes: data.retestNotes ?? null,
        ...(data.status ? { status: data.status } : {}),
        ...(data.retestOutcome === 'FIXED' && !existing.remediatedAt
          ? { remediatedAt: new Date() }
          : {}),
      })
      .where(eq(findings.id, data.id))
      .returning();
    if (!row) throw new FindingNotFound(data.id);

    await writeAudit(tx, [
      {
        entityType: 'finding',
        entityId: data.id,
        action: 'UPDATE',
        field: 'retestOutcome',
        oldValue: existing.retestOutcome,
        newValue: data.retestOutcome,
      },
    ]);
    return row;
  });
}

export async function softDeleteFinding(id: string, db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(findings)
      .set({ deletedAt: new Date() })
      .where(and(eq(findings.id, id), isNull(findings.deletedAt)))
      .returning({ id: findings.id });
    if (!row) throw new FindingNotFound(id);
    await writeAudit(tx, [{ entityType: 'finding', entityId: id, action: 'DELETE' }]);
  });
}

export async function restoreFinding(id: string, db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(findings)
      .set({ deletedAt: null })
      .where(eq(findings.id, id))
      .returning({ id: findings.id });
    if (!row) throw new FindingNotFound(id);
    await writeAudit(tx, [{ entityType: 'finding', entityId: id, action: 'RESTORE' }]);
  });
}

export type FindingWithEvidence = Finding & { evidence: EvidenceAttachment[] };

export async function getFinding(
  id: string,
  db: Database = defaultDb,
): Promise<FindingWithEvidence | null> {
  const row = await db.query.findings.findFirst({
    where: and(eq(findings.id, id), isNull(findings.deletedAt)),
    with: { evidence: { orderBy: (t, { asc: ascOrder }) => [ascOrder(t.sortOrder)] } },
  });
  return row ?? null;
}

export interface FindingPage {
  rows: Finding[];
  total: number;
}

/**
 * Filtered, paginated finding list. Search uses the generated tsvector column and a GIN
 * index; `ILIKE '%term%'` would sequentially scan every Markdown body.
 */
export async function listFindings(
  filter: FindingFilter | Partial<FindingFilter> & { assessmentId: string },
  db: Database = defaultDb,
): Promise<FindingPage> {
  const data = findingFilterSchema.parse(filter);

  const conditions: SQL[] = [
    eq(findings.assessmentId, data.assessmentId),
    data.deleted ? isNotNull(findings.deletedAt) : isNull(findings.deletedAt),
  ];
  if (data.severities?.length) conditions.push(inArray(findings.severity, data.severities));
  if (data.statuses?.length) conditions.push(inArray(findings.status, data.statuses));
  if (data.search) {
    conditions.push(
      sql`${findings.searchVector} @@ websearch_to_tsquery('english', ${data.search})`,
    );
  }
  if (data.awaitingRetest) {
    conditions.push(eq(findings.status, 'REMEDIATED'));
    conditions.push(eq(findings.retestOutcome, 'NOT_RETESTED'));
  }
  const where = and(...conditions);

  const orderBy = {
    SEVERITY: [desc(findings.severityRank), asc(findings.ref)],
    REF: [asc(findings.ref)],
    MANUAL: [asc(findings.sortOrder), asc(findings.ref)],
    UPDATED: [desc(findings.updatedAt)],
  }[data.sort];

  const [rows, totals] = await Promise.all([
    db.select().from(findings).where(where).orderBy(...orderBy).limit(data.limit).offset(data.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(findings).where(where),
  ]);

  return { rows, total: totals[0]?.total ?? 0 };
}

export async function reorderFindings(
  input: { assessmentId: string; order: string[] },
  db: Database = defaultDb,
): Promise<void> {
  const data = reorderFindingsSchema.parse(input);

  await db.transaction(async (tx) => {
    /**
     * One statement for the whole reorder. Issuing an UPDATE per finding turns a drag
     * of a 200-finding list into 200 round trips.
     */
    const values = sql.join(
      data.order.map((id, index) => sql`(${id}::uuid, ${index}::integer)`),
      sql`, `,
    );
    await tx.execute(sql`
      update ${findings} as f
         set sort_order = v.sort_order,
             updated_at = now()
        from (values ${values}) as v(id, sort_order)
       where f.id = v.id
         and f.assessment_id = ${data.assessmentId}::uuid
    `);
  });
}

/**
 * How many findings are waiting for the assessor to verify a reported fix. Counted in
 * the database rather than by filtering a loaded list, so it stays cheap as the archive
 * grows.
 */
/** Soft-deleted findings, so the workspace can offer them back rather than losing them. */
export async function deletedFindingCount(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(findings)
    .where(and(eq(findings.assessmentId, assessmentId), isNotNull(findings.deletedAt)));
  return row?.count ?? 0;
}

export async function awaitingRetestCount(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(findings)
    .where(
      and(
        eq(findings.assessmentId, assessmentId),
        isNull(findings.deletedAt),
        eq(findings.status, 'REMEDIATED'),
        eq(findings.retestOutcome, 'NOT_RETESTED'),
      ),
    );
  return row?.count ?? 0;
}

/** Cross-assessment severity rollup used by the report risk summary. */
export async function severityBreakdown(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<Record<string, number>> {
  const rows = await db
    .select({ severity: findings.severity, count: sql<number>`count(*)::int` })
    .from(findings)
    .where(and(eq(findings.assessmentId, assessmentId), isNull(findings.deletedAt)))
    .groupBy(findings.severity);
  return Object.fromEntries(rows.map((row) => [row.severity, row.count]));
}

function severityColumns(severity: DerivedSeverity) {
  return {
    severity: severity.severity,
    severityRank: severity.severityRank,
    cvssVector: severity.cvssVector,
    cvssScore: severity.cvssScore,
    cvssVersion: severity.cvssVersion,
    severityOverridden: severity.severityOverridden,
    severityOverrideReason: severity.severityOverrideReason,
  };
}

export class FindingNotFound extends Error {
  constructor(readonly id: string) {
    super(`Finding ${id} not found`);
    this.name = 'FindingNotFound';
  }
}

export class FindingParentMissing extends Error {
  constructor(readonly assessmentId: string) {
    super(`Assessment ${assessmentId} not found or deleted`);
    this.name = 'FindingParentMissing';
  }
}

export class FindingTypeOutOfScope extends UserFacingError {
  constructor(
    readonly type: AssessmentType,
    readonly allowed: AssessmentType[],
  ) {
    super(
      `Finding type ${type} is not in this project's scope. Selected activities: ${allowed.join(', ')}.`,
    );
    this.name = 'FindingTypeOutOfScope';
  }
}

export class CustomFieldsTypeMismatch extends UserFacingError {
  constructor(
    readonly expected: string,
    readonly received: string,
  ) {
    super(`customFields.kind must be ${expected} for this activity, received ${received}`);
    this.name = 'CustomFieldsTypeMismatch';
  }
}
