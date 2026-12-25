import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { db as defaultDb, type Database } from '@/db/client';
import {
  assessmentScopeItems,
  assessments,
  evidenceAttachments,
  findings,
  reportFindings,
  reportTemplates,
  reports,
  type Assessment,
  type EvidenceAttachment,
  type Finding,
  type Report,
  type ReportTemplate,
  type ScopeItem,
} from '@/db/schema';
import { writeAudit } from '@/lib/audit';
import { SEVERITY_ORDER } from '@/lib/severity';
import { stripUndefined } from '@/lib/utils';
import {
  createReportSchema,
  setReportFindingsSchema,
  updateReportSchema,
  upsertReportTemplateSchema,
  type CreateReportInput,
  type UpdateReportInput,
  type UpsertReportTemplateInput,
} from '@/lib/validation/report';
import {
  DEFAULT_HEADER_FOOTER,
  DEFAULT_SECTIONS,
  headerFooterConfigSchema,
  sectionsConfigSchema,
  type HeaderFooterConfig,
  type SectionsConfig,
} from '@/lib/validation/report-config';

/*
 * Reports and report layouts.
 *
 * The invariant that matters: a report snapshots its section layout at creation, so
 * editing a template can never restructure a document already sent to a client. A
 * report's own copy is editable from the builder.
 */

export async function upsertReportTemplate(
  input: UpsertReportTemplateInput,
  db: Database = defaultDb,
): Promise<ReportTemplate> {
  const data = upsertReportTemplateSchema.parse(input);
  const values = {
    name: data.name,
    assessmentType: data.assessmentType ?? null,
    sectionsConfig: data.sectionsConfig,
    headerFooterConfig: data.headerFooterConfig,
    isDefault: data.isDefault,
  };

  return db.transaction(async (tx) => {
    // "Default" is a single slot, so claiming it releases whoever held it. Enforced here
    // rather than by a partial unique index so the switch is one statement, not an error
    // the caller has to recover from.
    if (data.isDefault) {
      await tx
        .update(reportTemplates)
        .set({ isDefault: false })
        .where(eq(reportTemplates.isDefault, true));
    }

    if (data.id) {
      const [row] = await tx
        .update(reportTemplates)
        .set(values)
        .where(and(eq(reportTemplates.id, data.id), isNull(reportTemplates.deletedAt)))
        .returning();
      if (!row) throw new ReportTemplateNotFound(data.id);
      return row;
    }
    const [row] = await tx.insert(reportTemplates).values(values).returning();
    if (!row) throw new Error('Insert returned no report template row');
    return row;
  });
}

/**
 * Soft delete. Reports snapshot their layout at creation, so removing a template cannot
 * disturb an issued document — but `reports.report_template_id` still points here, and a
 * hard delete would null that provenance.
 */
export async function softDeleteReportTemplate(
  id: string,
  db: Database = defaultDb,
): Promise<void> {
  const [row] = await db
    .update(reportTemplates)
    .set({ deletedAt: new Date(), isDefault: false })
    .where(and(eq(reportTemplates.id, id), isNull(reportTemplates.deletedAt)))
    .returning({ id: reportTemplates.id });
  if (!row) throw new ReportTemplateNotFound(id);
}

export async function getReportTemplate(
  id: string,
  db: Database = defaultDb,
): Promise<ReportTemplate | null> {
  const row = await db.query.reportTemplates.findFirst({
    where: and(eq(reportTemplates.id, id), isNull(reportTemplates.deletedAt)),
  });
  return row ?? null;
}

export async function listReportTemplates(db: Database = defaultDb): Promise<ReportTemplate[]> {
  return db
    .select()
    .from(reportTemplates)
    .where(isNull(reportTemplates.deletedAt))
    .orderBy(desc(reportTemplates.isDefault), asc(reportTemplates.name));
}

/**
 * Creates a report instance. The section layout is *snapshotted* from the template so a
 * later template edit cannot retroactively change the structure of a document that has
 * already been sent to a client.
 */
export async function createReport(
  input: CreateReportInput,
  db: Database = defaultDb,
): Promise<Report> {
  const data = createReportSchema.parse(input);

  return db.transaction(async (tx) => {
    const assessment = await tx.query.assessments.findFirst({
      where: and(eq(assessments.id, data.assessmentId), isNull(assessments.deletedAt)),
    });
    if (!assessment) throw new ReportParentMissing(data.assessmentId);

    let sectionsConfig: SectionsConfig = DEFAULT_SECTIONS;
    let headerFooterConfig: HeaderFooterConfig = DEFAULT_HEADER_FOOTER;

    if (data.reportTemplateId) {
      const template = await tx.query.reportTemplates.findFirst({
        where: eq(reportTemplates.id, data.reportTemplateId),
      });
      if (!template) throw new ReportTemplateNotFound(data.reportTemplateId);
      sectionsConfig = sectionsConfigSchema.parse(template.sectionsConfig);
      headerFooterConfig = headerFooterConfigSchema.parse(template.headerFooterConfig);
    }

    const [row] = await tx
      .insert(reports)
      .values({
        assessmentId: data.assessmentId,
        reportTemplateId: data.reportTemplateId ?? null,
        title: data.title,
        version: data.version,
        watermark: data.watermark ?? 'CONFIDENTIAL — DRAFT',
        sectionsConfig,
        headerFooterConfig,
      })
      .returning();
    if (!row) throw new Error('Insert returned no report row');

    if (data.includeAllFindings) {
      // Seed inclusion rows worst-severity-first in one INSERT ... SELECT so report
      // creation does not depend on loading every finding into Node.
      await tx.execute(sql`
        insert into ${reportFindings} (report_id, finding_id, included, sort_order)
        select ${row.id}::uuid,
               f.id,
               true,
               (row_number() over (order by f.severity_rank desc, f.ref asc) - 1)::integer
          from ${findings} f
         where f.assessment_id = ${data.assessmentId}::uuid
           and f.deleted_at is null
        on conflict (report_id, finding_id) do nothing
      `);
    }

    await writeAudit(tx, [
      {
        entityType: 'report',
        entityId: row.id,
        action: 'CREATE',
        newValue: { title: row.title, version: row.version },
      },
    ]);
    return row;
  });
}

export async function updateReport(
  input: UpdateReportInput,
  db: Database = defaultDb,
): Promise<Report> {
  const { id, ...rest } = updateReportSchema.parse(input);
  const patch = stripUndefined(rest);

  return db.transaction(async (tx) => {
    const existing = await tx.query.reports.findFirst({
      where: and(eq(reports.id, id), isNull(reports.deletedAt)),
    });
    if (!existing) throw new ReportNotFound(id);

    const [row] = await tx.update(reports).set(patch).where(eq(reports.id, id)).returning();
    if (!row) throw new ReportNotFound(id);

    if (patch.status && patch.status !== existing.status) {
      await writeAudit(tx, [
        {
          entityType: 'report',
          entityId: id,
          action: 'UPDATE',
          field: 'status',
          oldValue: existing.status,
          newValue: patch.status,
        },
      ]);
    }
    return row;
  });
}

export async function setReportFindings(
  input: { reportId: string; entries: { findingId: string; included: boolean; sortOrder: number }[] },
  db: Database = defaultDb,
): Promise<void> {
  const data = setReportFindingsSchema.parse(input);
  if (data.entries.length === 0) return;

  await db.transaction(async (tx) => {
    // Single upsert for the whole checklist; a per-row loop would issue hundreds of
    // statements when the assessor clicks "include all confirmed".
    await tx
      .insert(reportFindings)
      .values(
        data.entries.map((entry) => ({
          reportId: data.reportId,
          findingId: entry.findingId,
          included: entry.included,
          sortOrder: entry.sortOrder,
        })),
      )
      .onConflictDoUpdate({
        target: [reportFindings.reportId, reportFindings.findingId],
        set: {
          included: sql`excluded.included`,
          sortOrder: sql`excluded.sort_order`,
          updatedAt: new Date(),
        },
      });
  });
}

export async function getReport(id: string, db: Database = defaultDb): Promise<Report | null> {
  const row = await db.query.reports.findFirst({
    where: and(eq(reports.id, id), isNull(reports.deletedAt)),
  });
  return row ?? null;
}

export async function listReportsForAssessment(
  assessmentId: string,
  db: Database = defaultDb,
): Promise<Report[]> {
  return db
    .select()
    .from(reports)
    .where(and(eq(reports.assessmentId, assessmentId), isNull(reports.deletedAt)))
    .orderBy(desc(reports.updatedAt));
}

export interface ReportFindingEntry {
  finding: Finding;
  included: boolean;
  sortOrder: number;
  evidence: EvidenceAttachment[];
}

export interface ReportBundle {
  report: Report;
  assessment: Assessment;
  scopeItems: ScopeItem[];
  entries: ReportFindingEntry[];
  severityCounts: { severity: (typeof SEVERITY_ORDER)[number]; count: number }[];
}

/**
 * Everything the preview page, PDF, Markdown and DOCX renderers need, in four queries.
 *
 * Evidence is fetched in one batched query keyed by finding id rather than one query per
 * finding — a 60-finding report would otherwise issue 60 round trips on every preview
 * render and every PDF export.
 */
export async function getReportBundle(
  reportId: string,
  db: Database = defaultDb,
): Promise<ReportBundle | null> {
  const report = await getReport(reportId, db);
  if (!report) return null;

  const [assessment, scopeItems, joined] = await Promise.all([
    db.query.assessments.findFirst({ where: eq(assessments.id, report.assessmentId) }),
    db
      .select()
      .from(assessmentScopeItems)
      .where(eq(assessmentScopeItems.assessmentId, report.assessmentId))
      .orderBy(asc(assessmentScopeItems.sortOrder), asc(assessmentScopeItems.createdAt)),
    db
      .select({
        finding: findings,
        included: reportFindings.included,
        sortOrder: reportFindings.sortOrder,
      })
      .from(reportFindings)
      .innerJoin(findings, eq(reportFindings.findingId, findings.id))
      .where(and(eq(reportFindings.reportId, reportId), isNull(findings.deletedAt)))
      .orderBy(asc(reportFindings.sortOrder), desc(findings.severityRank)),
  ]);

  if (!assessment) return null;

  const findingIds = joined.map((row) => row.finding.id);
  const evidenceRows = findingIds.length
    ? await db
        .select()
        .from(evidenceAttachments)
        .where(
          sql`${evidenceAttachments.findingId} = any(${sql.param(findingIds)}::uuid[])`,
        )
        .orderBy(asc(evidenceAttachments.sortOrder), asc(evidenceAttachments.createdAt))
    : [];

  const evidenceByFinding = new Map<string, EvidenceAttachment[]>();
  for (const row of evidenceRows) {
    if (!row.findingId) continue;
    const list = evidenceByFinding.get(row.findingId) ?? [];
    list.push(row);
    evidenceByFinding.set(row.findingId, list);
  }

  const counts = new Map<string, number>();
  for (const row of joined) {
    if (!row.included) continue;
    counts.set(row.finding.severity, (counts.get(row.finding.severity) ?? 0) + 1);
  }

  return {
    report,
    assessment,
    scopeItems,
    entries: joined.map((row) => ({
      finding: row.finding,
      included: row.included,
      sortOrder: row.sortOrder,
      evidence: evidenceByFinding.get(row.finding.id) ?? [],
    })),
    severityCounts: SEVERITY_ORDER.map((severity) => ({
      severity,
      count: counts.get(severity) ?? 0,
    })),
  };
}

/** Records the export in the audit trail and stamps generatedAt. */
export async function markReportExported(
  reportId: string,
  format: 'PDF' | 'MD' | 'DOCX',
  db: Database = defaultDb,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(reports).set({ generatedAt: new Date() }).where(eq(reports.id, reportId));
    await writeAudit(tx, [
      { entityType: 'report', entityId: reportId, action: 'EXPORT', field: 'format', newValue: format },
    ]);
  });
}

export class ReportNotFound extends Error {
  constructor(readonly id: string) {
    super(`Report ${id} not found`);
    this.name = 'ReportNotFound';
  }
}

export class ReportTemplateNotFound extends Error {
  constructor(readonly id: string) {
    super(`Report template ${id} not found`);
    this.name = 'ReportTemplateNotFound';
  }
}

export class ReportParentMissing extends Error {
  constructor(readonly id: string) {
    super(`Assessment ${id} not found or deleted`);
    this.name = 'ReportParentMissing';
  }
}
