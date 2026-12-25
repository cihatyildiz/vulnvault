import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db as defaultDb, type Database } from '@/db/client';
import {
  assessmentActivities,
  assessmentVariables,
  assessments,
  findings,
  type AssessmentActivity,
  type AssessmentVariable,
} from '@/db/schema';
import { ASSESSMENT_TYPES, type AssessmentType } from '@/db/schema/enums';
import { writeAudit } from '@/lib/audit';
import { UserFacingError } from '@/lib/errors';
import { AssessmentArchived } from './assessments';
import { assessmentVariableSchema, type AssessmentVariableInput } from '@/lib/validation/template-variables';
import { uuidField } from '@/lib/validation/common';

export const setActivitiesSchema = z.object({
  assessmentId: uuidField,
  /** A project's scope is a set: threat model *and* code review *and* graybox. */
  types: z.array(z.enum(ASSESSMENT_TYPES)).min(1).max(ASSESSMENT_TYPES.length),
  /** Default type for new findings; must be one of `types`. */
  primaryType: z.enum(ASSESSMENT_TYPES).optional(),
});

export type SetActivitiesInput = z.input<typeof setActivitiesSchema>;

export async function listActivities(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<AssessmentActivity[]> {
  return db
    .select()
    .from(assessmentActivities)
    .where(eq(assessmentActivities.assessmentId, assessmentId))
    .orderBy(asc(assessmentActivities.sortOrder));
}

export async function activityTypes(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<AssessmentType[]> {
  return (await listActivities(assessmentId, db)).map((row) => row.type);
}

/**
 * Replaces the project's selected scope.
 *
 * Removing an activity that findings already use is refused: silently orphaning those
 * findings would leave rows whose `custom_fields` shape no longer matches any selected
 * activity, and the report renderer would have no section to place them in.
 */
export async function setActivities(
  input: SetActivitiesInput,
  db: Database = defaultDb,
): Promise<AssessmentActivity[]> {
  const data = setActivitiesSchema.parse(input);
  const unique = [...new Set(data.types)];
  const primary = data.primaryType ?? unique[0];

  if (!primary || !unique.includes(primary)) {
    throw new InvalidActivitySelection(
      `primaryType ${primary ?? '(none)'} must be one of the selected activities`,
    );
  }

  return db.transaction(async (tx) => {
    const assessment = await tx.query.assessments.findFirst({
      where: and(eq(assessments.id, data.assessmentId), isNull(assessments.deletedAt)),
      columns: { id: true, archivedAt: true },
    });
    if (!assessment) throw new InvalidActivitySelection(`Assessment ${data.assessmentId} not found`);
    if (assessment.archivedAt) throw new AssessmentArchived(data.assessmentId);

    const inUse = await tx
      .selectDistinct({ type: findings.type })
      .from(findings)
      .where(and(eq(findings.assessmentId, data.assessmentId), isNull(findings.deletedAt)));

    const orphaned = inUse.map((row) => row.type).filter((type) => !unique.includes(type));
    if (orphaned.length > 0) {
      throw new ActivityInUse(orphaned);
    }

    await tx
      .delete(assessmentActivities)
      .where(eq(assessmentActivities.assessmentId, data.assessmentId));

    const rows = await tx
      .insert(assessmentActivities)
      .values(
        unique.map((type, index) => ({
          assessmentId: data.assessmentId,
          type,
          sortOrder: index,
        })),
      )
      .returning();

    await tx
      .update(assessments)
      .set({ type: primary })
      .where(eq(assessments.id, data.assessmentId));

    await writeAudit(tx, [
      {
        entityType: 'assessment',
        entityId: data.assessmentId,
        action: 'UPDATE',
        field: 'activities',
        newValue: { types: unique, primaryType: primary },
      },
    ]);

    return rows;
  });
}

export async function listVariables(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<AssessmentVariable[]> {
  return db
    .select()
    .from(assessmentVariables)
    .where(eq(assessmentVariables.assessmentId, assessmentId))
    .orderBy(asc(assessmentVariables.name));
}

/** Name → value map, ready to hand to template placeholder resolution. */
export async function variableMap(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<Record<string, string>> {
  const rows = await listVariables(assessmentId, db);
  return Object.fromEntries(rows.map((row) => [row.name, row.value]));
}

export async function upsertVariable(
  input: AssessmentVariableInput,
  db: Database = defaultDb,
): Promise<AssessmentVariable> {
  const data = assessmentVariableSchema.parse(input);
  const [row] = await db
    .insert(assessmentVariables)
    .values({
      assessmentId: data.assessmentId,
      name: data.name,
      value: data.value,
      description: data.description ?? null,
    })
    .onConflictDoUpdate({
      target: [assessmentVariables.assessmentId, assessmentVariables.name],
      set: { value: data.value, description: data.description ?? null, updatedAt: new Date() },
    })
    .returning();
  if (!row) throw new Error('Upsert returned no variable row');
  return row;
}

export async function deleteVariable(id: string, db: Database = defaultDb): Promise<void> {
  await db.delete(assessmentVariables).where(eq(assessmentVariables.id, id));
}

export class InvalidActivitySelection extends UserFacingError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidActivitySelection';
  }
}

export class ActivityInUse extends UserFacingError {
  constructor(readonly types: AssessmentType[]) {
    super(
      `Cannot remove activit${types.length === 1 ? 'y' : 'ies'} ${types.join(', ')}: findings of th${
        types.length === 1 ? 'at' : 'ose'
      } type already exist. Delete or retype them first.`,
    );
    this.name = 'ActivityInUse';
  }
}
