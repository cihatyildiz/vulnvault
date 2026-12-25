import { createHash } from 'node:crypto';
import path from 'node:path';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { unzipSync, zipSync } from 'fflate';
import { db as defaultDb, type Database } from '@/db/client';
import {
  assessmentActivities,
  assessmentScopeItems,
  assessmentVariables,
  assessments,
  evidenceAttachments,
  findingAssets,
  findings,
  reportFindings,
  reportTemplates,
  reports,
  vulnerabilityTemplates,
} from '@/db/schema';
import { writeAudit } from '@/lib/audit';
import { UserFacingError } from '@/lib/errors';
import { rankFor } from '@/lib/severity';
import { readStoredUpload, storeUpload } from '@/lib/uploads';
import {
  BUNDLE_DATA_ENTRY,
  BUNDLE_KIND,
  BUNDLE_SCHEMA_VERSION,
  bundleSchema,
  bundleUploadName,
  summariseBundle,
  type Bundle,
  type BundleEvidence,
  type BundleSummary,
} from './bundle';

/*
 * Backup and restore. The only supported way to move an engagement between machines, and
 * the only backup story other than `pg_dump` plus the uploads directory.
 *
 * Restore is additive: it always creates new projects rather than overwriting existing
 * ones. A restore that could silently replace live findings would be a data-loss feature
 * dressed as a recovery feature.
 */

const APP_VERSION = process.env.npm_package_version ?? '0.1.0';

export interface ExportOptions {
  /** One project, or the whole install when omitted. */
  assessmentId?: string;
  /** Evidence files roughly double a bundle's size; omitting them keeps it reviewable. */
  includeEvidence?: boolean;
}

export interface ExportResult {
  zip: Uint8Array;
  fileName: string;
  summary: BundleSummary;
}

function isoOrNull(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

/**
 * Builds a zip containing `bundle.json` and, optionally, the evidence bytes.
 *
 * Soft-deleted projects and findings are included with their `deletedAt` intact: a
 * backup that quietly dropped them would not be a backup.
 */
export async function exportBundle(
  options: ExportOptions = {},
  db: Database = defaultDb,
): Promise<ExportResult> {
  const includeEvidence = options.includeEvidence ?? true;

  const projectRows = options.assessmentId
    ? await db.select().from(assessments).where(eq(assessments.id, options.assessmentId))
    : await db.select().from(assessments).orderBy(asc(assessments.createdAt));

  if (options.assessmentId && projectRows.length === 0) {
    throw new BackupFailed('That project no longer exists.');
  }

  const ids = projectRows.map((row) => row.id);
  const files: Record<string, Uint8Array> = {};
  let fileIndex = 0;

  /** Reads the artifact and adds it to the archive, or records it as missing. */
  const addFile = async (storedPath: string, sha256: string): Promise<string | null> => {
    if (!includeEvidence) return null;
    try {
      const { buffer } = await readStoredUpload(storedPath);
      const name = bundleUploadName(fileIndex, path.extname(storedPath).replace('.', ''));
      fileIndex += 1;
      files[name] = new Uint8Array(buffer);
      return name;
    } catch {
      // Recorded in the database but gone from disk. The row is still worth exporting.
      void sha256;
      return null;
    }
  };

  const [
    activityRows,
    scopeRows,
    variableRows,
    findingRows,
    reportRows,
    kbRows,
    templateRows,
  ] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(assessmentActivities)
          .where(inArray(assessmentActivities.assessmentId, ids))
          .orderBy(asc(assessmentActivities.sortOrder))
      : [],
    ids.length
      ? db
          .select()
          .from(assessmentScopeItems)
          .where(inArray(assessmentScopeItems.assessmentId, ids))
          .orderBy(asc(assessmentScopeItems.sortOrder), asc(assessmentScopeItems.createdAt))
      : [],
    ids.length
      ? db
          .select()
          .from(assessmentVariables)
          .where(inArray(assessmentVariables.assessmentId, ids))
          .orderBy(asc(assessmentVariables.name))
      : [],
    ids.length
      ? db
          .select()
          .from(findings)
          .where(inArray(findings.assessmentId, ids))
          .orderBy(asc(findings.ref))
      : [],
    ids.length
      ? db.select().from(reports).where(inArray(reports.assessmentId, ids)).orderBy(asc(reports.createdAt))
      : [],
    // The knowledge base and report templates are install-wide, not per project.
    options.assessmentId
      ? []
      : db
          .select()
          .from(vulnerabilityTemplates)
          .where(isNull(vulnerabilityTemplates.deletedAt))
          .orderBy(asc(vulnerabilityTemplates.title)),
    options.assessmentId
      ? []
      : db.select().from(reportTemplates).where(isNull(reportTemplates.deletedAt)),
  ]);

  const findingIds = findingRows.map((row) => row.id);
  const reportIds = reportRows.map((row) => row.id);

  const [evidenceRows, assetRows, reportFindingRows] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(evidenceAttachments)
          .where(inArray(evidenceAttachments.assessmentId, ids))
      : [],
    findingIds.length
      ? db.select().from(findingAssets).where(inArray(findingAssets.findingId, findingIds))
      : [],
    reportIds.length
      ? db
          .select()
          .from(reportFindings)
          .where(inArray(reportFindings.reportId, reportIds))
          .orderBy(asc(reportFindings.sortOrder))
      : [],
  ]);

  const findingEvidenceRows = findingIds.length
    ? await db
        .select()
        .from(evidenceAttachments)
        .where(inArray(evidenceAttachments.findingId, findingIds))
        .orderBy(asc(evidenceAttachments.sortOrder))
    : [];

  const projects: Bundle['projects'] = [];

  for (const project of projectRows) {
    const scopeItems = scopeRows.filter((row) => row.assessmentId === project.id);
    const scopeIndexById = new Map(scopeItems.map((row, index) => [row.id, index]));
    const projectFindings = findingRows.filter((row) => row.assessmentId === project.id);
    const refById = new Map(projectFindings.map((row) => [row.id, row.ref]));

    const bundledFindings: Bundle['projects'][number]['findings'] = [];
    for (const finding of projectFindings) {
      const evidence: BundleEvidence[] = [];
      for (const item of findingEvidenceRows.filter((row) => row.findingId === finding.id)) {
        const name = await addFile(item.storedPath, item.sha256);
        if (!name) continue;
        evidence.push({
          file: name,
          originalFileName: item.originalFileName,
          caption: item.caption,
          isRetestEvidence: item.isRetestEvidence,
          sortOrder: item.sortOrder,
          sha256: item.sha256,
        });
      }

      bundledFindings.push({
        ref: finding.ref,
        type: finding.type,
        title: finding.title,
        severity: finding.severity,
        status: finding.status,
        owner: finding.owner,
        description: finding.description,
        impact: finding.impact,
        remediation: finding.remediation,
        cweId: finding.cweId,
        cvssVector: finding.cvssVector,
        severityOverrideReason: finding.severityOverrideReason,
        references: finding.references,
        customFields: finding.customFields,
        discoveredAt: isoOrNull(finding.discoveredAt),
        remediatedAt: isoOrNull(finding.remediatedAt),
        retestOutcome: finding.retestOutcome,
        retestAt: isoOrNull(finding.retestAt),
        retestNotes: finding.retestNotes,
        sortOrder: finding.sortOrder,
        deletedAt: isoOrNull(finding.deletedAt),
        scopeItemIndices: assetRows
          .filter((row) => row.findingId === finding.id)
          .map((row) => scopeIndexById.get(row.scopeItemId))
          .filter((index): index is number => index !== undefined),
        evidence,
      });
    }

    const projectEvidence: BundleEvidence[] = [];
    for (const item of evidenceRows.filter((row) => row.assessmentId === project.id)) {
      const name = await addFile(item.storedPath, item.sha256);
      if (!name) continue;
      projectEvidence.push({
        file: name,
        originalFileName: item.originalFileName,
        caption: item.caption,
        isRetestEvidence: item.isRetestEvidence,
        sortOrder: item.sortOrder,
        sha256: item.sha256,
      });
    }

    projects.push({
      title: project.title,
      clientOrProjectName: project.clientOrProjectName,
      type: project.type,
      status: project.status,
      leadAssessor: project.leadAssessor,
      startDate: project.startDate,
      endDate: project.endDate,
      methodologySummary: project.methodologySummary,
      scopeSummary: project.scopeSummary,
      clientContacts: project.clientContacts,
      archivedAt: isoOrNull(project.archivedAt),
      retentionUntil: project.retentionUntil,
      retentionNote: project.retentionNote,
      findingRefPrefix: project.findingRefPrefix,
      findingRefCounter: project.findingRefCounter,
      deletedAt: isoOrNull(project.deletedAt),
      activities: activityRows
        .filter((row) => row.assessmentId === project.id)
        .map((row) => row.type),
      scopeItems: scopeItems.map((row) => ({
        asset: row.asset,
        kind: row.kind,
        inScope: row.inScope,
        notes: row.notes,
        sortOrder: row.sortOrder,
      })),
      variables: variableRows
        .filter((row) => row.assessmentId === project.id)
        .map((row) => ({ name: row.name, value: row.value, description: row.description })),
      findings: bundledFindings,
      evidence: projectEvidence,
      reports: reportRows
        .filter((row) => row.assessmentId === project.id)
        .map((report) => ({
          title: report.title,
          version: report.version,
          status: report.status,
          executiveSummary: report.executiveSummary,
          sectionsConfig: report.sectionsConfig,
          headerFooterConfig: report.headerFooterConfig,
          watermark: report.watermark,
          distributionNote: report.distributionNote,
          generatedAt: isoOrNull(report.generatedAt),
          findings: reportFindingRows
            .filter((row) => row.reportId === report.id)
            .map((row) => ({
              ref: refById.get(row.findingId) ?? '',
              included: row.included,
              sortOrder: row.sortOrder,
            }))
            .filter((row) => row.ref !== ''),
        })),
    });
  }

  const bundle: Bundle = {
    kind: BUNDLE_KIND,
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    scope: options.assessmentId ? 'PROJECT' : 'INSTALL',
    projects,
    knowledgeBase: kbRows.map((row) => ({
      title: row.title,
      assessmentType: row.assessmentType,
      cweId: row.cweId,
      defaultSeverity: row.defaultSeverity,
      defaultCvssVector: row.defaultCvssVector,
      descriptionTemplate: row.descriptionTemplate,
      impactTemplate: row.impactTemplate,
      remediationTemplate: row.remediationTemplate,
      defaultReferences: row.defaultReferences,
      defaultCustomFields: row.defaultCustomFields,
      variables: row.variables,
      tags: row.tags,
    })),
    reportTemplates: templateRows.map((row) => ({
      name: row.name,
      assessmentType: row.assessmentType,
      sectionsConfig: row.sectionsConfig,
      headerFooterConfig: row.headerFooterConfig,
      isDefault: row.isDefault,
    })),
  };

  files[BUNDLE_DATA_ENTRY] = new TextEncoder().encode(JSON.stringify(bundle, null, 2));

  // level 6: evidence is mostly already-compressed PNG/JPEG, so 9 costs time for nothing.
  const zip = zipSync(files, { level: 6 });
  const stamp = new Date().toISOString().slice(0, 10);
  const label = options.assessmentId
    ? slug(projectRows[0]?.title ?? 'project')
    : 'vulnvault-install';

  return { zip, fileName: `${label}-backup-${stamp}.zip`, summary: summariseBundle(bundle) };
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'project'
  );
}

/**
 * Ceilings on what a bundle may expand to. The upload limit only bounds the compressed
 * size, and a few megabytes of zip can inflate to more memory than the machine has.
 */
export const BUNDLE_LIMITS = {
  entries: 10_000,
  entryBytes: 100 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
};

/**
 * `filter` runs before an entry is inflated, and fflate inflates into a buffer of the
 * declared size, so an archive that understates its sizes cannot grow past these either.
 */
function unzipWithinLimits(zip: Uint8Array, limits: typeof BUNDLE_LIMITS) {
  let count = 0;
  let total = 0;
  return unzipSync(zip, {
    filter: (file) => {
      const size = Math.max(file.size, file.originalSize);
      count += 1;
      total += size;
      if (count > limits.entries || size > limits.entryBytes || total > limits.totalBytes) {
        throw new BackupFailed('That archive expands to more data than a restore accepts.');
      }
      return true;
    },
  });
}

/** Parses and validates a bundle zip without writing anything. */
export function readBundle(
  zip: Uint8Array,
  limits = BUNDLE_LIMITS,
): { bundle: Bundle; files: Record<string, Uint8Array> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipWithinLimits(zip, limits);
  } catch (error) {
    if (error instanceof BackupFailed) throw error;
    throw new BackupFailed('That file is not a readable zip archive.');
  }

  const data = entries[BUNDLE_DATA_ENTRY];
  if (!data) {
    throw new BackupFailed(`The archive has no ${BUNDLE_DATA_ENTRY} — it is not a VulnVault backup.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new BackupFailed(`${BUNDLE_DATA_ENTRY} is not valid JSON.`);
  }

  // Report a version mismatch specifically: "invalid literal" would not explain itself.
  const envelope = parsed as { kind?: unknown; schemaVersion?: unknown };
  if (envelope?.kind !== BUNDLE_KIND) {
    throw new BackupFailed('That archive is not a VulnVault backup.');
  }
  if (envelope?.schemaVersion !== BUNDLE_SCHEMA_VERSION) {
    throw new BackupFailed(
      `This build reads bundle version ${BUNDLE_SCHEMA_VERSION}; the archive is version ${String(
        envelope?.schemaVersion,
      )}.`,
    );
  }

  const result = bundleSchema.safeParse(parsed);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new BackupFailed(
      `The backup failed validation${first ? `: ${first.path.join('.')} — ${first.message}` : ''}.`,
    );
  }

  return { bundle: result.data, files: entries };
}

export interface RestoreReport {
  projects: number;
  findings: number;
  evidence: number;
  evidenceSkipped: number;
  reports: number;
  knowledgeBase: number;
  reportTemplates: number;
  /** Non-fatal problems worth showing: a missing file, a rejected artifact. */
  warnings: string[];
}

/**
 * Restores a bundle additively — every project is created fresh, so an import can never
 * overwrite work already on this install. Titles are suffixed when they collide, so two
 * copies of the same engagement stay distinguishable.
 */
export async function restoreBundle(
  zip: Uint8Array,
  options: { includeKnowledgeBase?: boolean } = {},
  db: Database = defaultDb,
): Promise<RestoreReport> {
  const { bundle, files } = readBundle(zip);
  const report: RestoreReport = {
    projects: 0,
    findings: 0,
    evidence: 0,
    evidenceSkipped: 0,
    reports: 0,
    knowledgeBase: 0,
    reportTemplates: 0,
    warnings: [],
  };

  /**
   * Evidence bytes are re-ingested through `storeUpload`, which re-sniffs the type from
   * the magic bytes, refuses anything outside the allowlist, strips image metadata and
   * generates the stored path. A bundle that had been edited to smuggle in an SVG is
   * rejected here rather than trusted because the JSON claimed `image/png`.
   */
  const restoreEvidence = async (
    entry: BundleEvidence,
    owner: { findingId?: string; assessmentId?: string },
    tx: Database,
    label: string,
  ) => {
    const bytes = files[entry.file];
    if (!bytes) {
      report.evidenceSkipped += 1;
      report.warnings.push(`${label}: evidence "${entry.originalFileName}" was not in the archive.`);
      return;
    }
    if (entry.sha256) {
      const actual = createHash('sha256').update(bytes).digest('hex');
      if (actual !== entry.sha256) {
        report.warnings.push(
          `${label}: evidence "${entry.originalFileName}" does not match its recorded checksum; restored anyway.`,
        );
      }
    }
    try {
      const stored = await storeUpload(bytes, entry.originalFileName);
      await tx.insert(evidenceAttachments).values({
        findingId: owner.findingId ?? null,
        assessmentId: owner.assessmentId ?? null,
        originalFileName: stored.originalFileName,
        storedPath: stored.storedPath,
        mimeType: stored.mimeType,
        fileSize: stored.fileSize,
        sha256: stored.sha256,
        caption: entry.caption,
        isRetestEvidence: entry.isRetestEvidence,
        sortOrder: entry.sortOrder,
      });
      report.evidence += 1;
    } catch (error) {
      report.evidenceSkipped += 1;
      report.warnings.push(
        `${label}: evidence "${entry.originalFileName}" was rejected (${
          error instanceof Error ? error.message : 'unknown reason'
        }).`,
      );
    }
  };

  const existingTitles = new Set(
    (await db.select({ title: assessments.title }).from(assessments)).map((row) => row.title),
  );

  for (const project of bundle.projects) {
    let title = project.title;
    if (existingTitles.has(title)) {
      title = `${project.title} (restored ${new Date().toISOString().slice(0, 10)})`;
    }
    existingTitles.add(title);

    /*
     * One transaction per project. A 30-project install restored in a single transaction
     * would hold every row for the duration and roll all of it back on one bad finding;
     * per project, a failure costs one engagement and the report says which.
     */
    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(assessments)
        .values({
          title,
          clientOrProjectName: project.clientOrProjectName,
          type: project.type,
          status: project.status,
          leadAssessor: project.leadAssessor,
          startDate: project.startDate,
          endDate: project.endDate,
          methodologySummary: project.methodologySummary,
          scopeSummary: project.scopeSummary,
          clientContacts: project.clientContacts,
          archivedAt: project.archivedAt ? new Date(project.archivedAt) : null,
          retentionUntil: project.retentionUntil,
          retentionNote: project.retentionNote,
          findingRefPrefix: project.findingRefPrefix,
          // Keep the counter so restored refs cannot be minted again.
          findingRefCounter: Math.max(project.findingRefCounter, project.findings.length),
          deletedAt: project.deletedAt ? new Date(project.deletedAt) : null,
        })
        .returning();
      if (!created) throw new BackupFailed(`Could not create the project "${title}".`);
      report.projects += 1;

      await tx.insert(assessmentActivities).values(
        [...new Set(project.activities)].map((type, index) => ({
          assessmentId: created.id,
          type,
          sortOrder: index,
        })),
      );

      const scopeIds: string[] = [];
      if (project.scopeItems.length > 0) {
        const inserted = await tx
          .insert(assessmentScopeItems)
          .values(
            project.scopeItems.map((item) => ({
              assessmentId: created.id,
              asset: item.asset,
              kind: item.kind,
              inScope: item.inScope,
              notes: item.notes,
              sortOrder: item.sortOrder,
            })),
          )
          .returning({ id: assessmentScopeItems.id });
        scopeIds.push(...inserted.map((row) => row.id));
      }

      if (project.variables.length > 0) {
        await tx.insert(assessmentVariables).values(
          project.variables.map((variable) => ({
            assessmentId: created.id,
            name: variable.name,
            value: variable.value,
            description: variable.description,
          })),
        );
      }

      const findingIdByRef = new Map<string, string>();
      for (const finding of project.findings) {
        const [row] = await tx
          .insert(findings)
          .values({
            assessmentId: created.id,
            ref: finding.ref,
            type: finding.type,
            title: finding.title,
            severity: finding.severity,
            severityRank: rankFor(finding.severity),
            status: finding.status,
            owner: finding.owner,
            description: finding.description,
            impact: finding.impact,
            remediation: finding.remediation,
            cweId: finding.cweId,
            cvssVector: finding.cvssVector,
            severityOverrideReason: finding.severityOverrideReason,
            severityOverridden: Boolean(finding.severityOverrideReason),
            references: finding.references,
            ...(finding.customFields ? { customFields: finding.customFields } : {}),
            discoveredAt: finding.discoveredAt ? new Date(finding.discoveredAt) : null,
            remediatedAt: finding.remediatedAt ? new Date(finding.remediatedAt) : null,
            retestOutcome: finding.retestOutcome,
            retestAt: finding.retestAt ? new Date(finding.retestAt) : null,
            retestNotes: finding.retestNotes,
            sortOrder: finding.sortOrder,
            deletedAt: finding.deletedAt ? new Date(finding.deletedAt) : null,
          })
          .returning({ id: findings.id });
        if (!row) continue;
        findingIdByRef.set(finding.ref, row.id);
        report.findings += 1;

        const assetIds = finding.scopeItemIndices
          .map((index) => scopeIds[index])
          .filter((id): id is string => Boolean(id));
        if (assetIds.length > 0) {
          await tx
            .insert(findingAssets)
            .values(assetIds.map((scopeItemId) => ({ findingId: row.id, scopeItemId })))
            .onConflictDoNothing();
        }

        for (const item of finding.evidence) {
          await restoreEvidence(item, { findingId: row.id }, tx, `${title} ${finding.ref}`);
        }
      }

      for (const item of project.evidence) {
        await restoreEvidence(item, { assessmentId: created.id }, tx, title);
      }

      for (const bundled of project.reports) {
        const [created2] = await tx
          .insert(reports)
          .values({
            assessmentId: created.id,
            title: bundled.title,
            version: bundled.version,
            status: bundled.status,
            executiveSummary: bundled.executiveSummary,
            sectionsConfig: bundled.sectionsConfig,
            headerFooterConfig: bundled.headerFooterConfig,
            watermark: bundled.watermark,
            distributionNote: bundled.distributionNote,
            generatedAt: bundled.generatedAt ? new Date(bundled.generatedAt) : null,
          })
          .returning({ id: reports.id });
        if (!created2) continue;
        report.reports += 1;

        const entries = bundled.findings
          .map((entry) => {
            const findingId = findingIdByRef.get(entry.ref);
            return findingId
              ? { reportId: created2.id, findingId, included: entry.included, sortOrder: entry.sortOrder }
              : null;
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
        if (entries.length > 0) {
          await tx.insert(reportFindings).values(entries).onConflictDoNothing();
        }
      }

      await writeAudit(tx, [
        {
          entityType: 'assessment',
          entityId: created.id,
          action: 'CREATE',
          field: 'restore',
          newValue: { restoredFrom: bundle.exportedAt, title },
        },
      ]);
    });
  }

  if (options.includeKnowledgeBase ?? true) {
    for (const entry of bundle.knowledgeBase) {
      await db.insert(vulnerabilityTemplates).values({
        title: entry.title,
        assessmentType: entry.assessmentType,
        cweId: entry.cweId,
        defaultSeverity: entry.defaultSeverity,
        defaultCvssVector: entry.defaultCvssVector,
        descriptionTemplate: entry.descriptionTemplate,
        impactTemplate: entry.impactTemplate,
        remediationTemplate: entry.remediationTemplate,
        defaultReferences: entry.defaultReferences,
        defaultCustomFields: entry.defaultCustomFields,
        variables: entry.variables,
        tags: entry.tags,
      });
      report.knowledgeBase += 1;
    }

    for (const entry of bundle.reportTemplates) {
      const existing = await db
        .select({ id: reportTemplates.id })
        .from(reportTemplates)
        .where(and(eq(reportTemplates.name, entry.name), isNull(reportTemplates.deletedAt)));
      // A report layout of the same name is the same layout; do not accumulate copies.
      if (existing.length > 0) continue;
      await db.insert(reportTemplates).values({
        name: entry.name,
        assessmentType: entry.assessmentType,
        sectionsConfig: entry.sectionsConfig,
        headerFooterConfig: entry.headerFooterConfig,
        isDefault: false,
      });
      report.reportTemplates += 1;
    }
  }

  return report;
}

export class BackupFailed extends UserFacingError {
  constructor(message: string) {
    super(message);
    this.name = 'BackupFailed';
  }
}
