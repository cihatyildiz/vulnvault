import { z } from 'zod';
import { ASSESSMENT_STATUSES, ASSESSMENT_TYPES, FINDING_STATUSES, REPORT_STATUSES, RETEST_OUTCOMES, SEVERITIES } from '@/db/schema/enums';
import { clientContactsSchema } from '@/lib/validation/contacts';
import { findingCustomFieldsSchema } from '@/lib/validation/custom-fields';
import { referenceLinks } from '@/lib/validation/common';
import { headerFooterConfigSchema, sectionsConfigSchema } from '@/lib/validation/report-config';
import { templateVariableSchema } from '@/lib/validation/template-variables';

/**
 * On-disk shape of a backup bundle.
 *
 * A bundle is **untrusted input** — it may have been edited, or produced by a different
 * version — so it is parsed with the same rigour as a form submission. Restore never
 * trusts a stored path, a mime type or a checksum from the file: evidence bytes are
 * re-sniffed and re-written through `lib/uploads.ts`, which is still the only place a
 * filesystem path is constructed.
 *
 * Two tables are deliberately absent. `audit_log` would assert a change history that did
 * not happen on the importing install, and `purge_log` is proof of a deletion performed
 * elsewhere; copying either would be a false record.
 */
export const BUNDLE_SCHEMA_VERSION = 1;
export const BUNDLE_KIND = 'VULNVAULT_BACKUP';

/** Path inside the zip that holds the metadata; evidence lives under `uploads/`. */
export const BUNDLE_DATA_ENTRY = 'bundle.json';
export const BUNDLE_UPLOAD_PREFIX = 'uploads/';

const isoDateTime = z.string().min(1).max(40);
const nullableIso = isoDateTime.nullable().default(null);

/** Evidence metadata. `file` names an entry in the zip; the bytes are the source of truth. */
const evidenceEntry = z.object({
  file: z.string().min(1).max(300),
  originalFileName: z.string().min(1).max(300),
  caption: z.string().max(500).nullable().default(null),
  isRetestEvidence: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  /** Recorded for the report, and compared against the restored bytes. */
  sha256: z.string().length(64).optional(),
});

const findingEntry = z.object({
  ref: z.string().min(1).max(24),
  type: z.enum(ASSESSMENT_TYPES),
  title: z.string().min(1).max(500),
  severity: z.enum(SEVERITIES),
  status: z.enum(FINDING_STATUSES),
  owner: z.string().max(200).nullable().default(null),
  description: z.string().default(''),
  impact: z.string().default(''),
  remediation: z.string().default(''),
  cweId: z.string().max(16).nullable().default(null),
  cvssVector: z.string().max(300).nullable().default(null),
  severityOverrideReason: z.string().max(2000).nullable().default(null),
  references: referenceLinks.default([]),
  customFields: findingCustomFieldsSchema.optional(),
  discoveredAt: nullableIso,
  remediatedAt: nullableIso,
  retestOutcome: z.enum(RETEST_OUTCOMES).default('NOT_RETESTED'),
  retestAt: nullableIso,
  retestNotes: z.string().nullable().default(null),
  sortOrder: z.number().int().min(0).max(1_000_000).default(0),
  deletedAt: nullableIso,
  /** Indices into the project's `scopeItems`, so asset links survive the new ids. */
  scopeItemIndices: z.array(z.number().int().min(0)).default([]),
  evidence: z.array(evidenceEntry).default([]),
});

const reportEntry = z.object({
  title: z.string().min(1).max(300),
  version: z.string().max(16).default('0.1'),
  status: z.enum(REPORT_STATUSES).default('DRAFT'),
  executiveSummary: z.string().default(''),
  sectionsConfig: sectionsConfigSchema,
  headerFooterConfig: headerFooterConfigSchema,
  watermark: z.string().nullable().default(null),
  distributionNote: z.string().nullable().default(null),
  generatedAt: nullableIso,
  /** Inclusion and ordering, by finding ref rather than id. */
  findings: z
    .array(
      z.object({
        ref: z.string().min(1).max(24),
        included: z.boolean().default(true),
        sortOrder: z.number().int().min(0).max(1_000_000).default(0),
      }),
    )
    .default([]),
});

const projectEntry = z.object({
  title: z.string().min(1).max(300),
  clientOrProjectName: z.string().min(1).max(300),
  type: z.enum(ASSESSMENT_TYPES),
  status: z.enum(ASSESSMENT_STATUSES).default('DRAFT'),
  leadAssessor: z.string().min(1).max(200),
  startDate: z.string().nullable().default(null),
  endDate: z.string().nullable().default(null),
  methodologySummary: z.string().nullable().default(null),
  scopeSummary: z.string().nullable().default(null),
  clientContacts: clientContactsSchema.default([]),
  archivedAt: nullableIso,
  retentionUntil: z.string().nullable().default(null),
  retentionNote: z.string().max(500).nullable().default(null),
  findingRefPrefix: z.string().min(1).max(8).default('F'),
  findingRefCounter: z.number().int().min(0).default(0),
  deletedAt: nullableIso,
  activities: z.array(z.enum(ASSESSMENT_TYPES)).min(1),
  scopeItems: z
    .array(
      z.object({
        asset: z.string().min(1).max(500),
        kind: z.string().max(100).nullable().default(null),
        inScope: z.boolean().default(true),
        notes: z.string().max(2000).nullable().default(null),
        sortOrder: z.number().int().min(0).max(100_000).default(0),
      }),
    )
    .default([]),
  variables: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        value: z.string().default(''),
        description: z.string().nullable().default(null),
      }),
    )
    .default([]),
  findings: z.array(findingEntry).default([]),
  /** Evidence attached to the project rather than to a finding (scope letters, etc.). */
  evidence: z.array(evidenceEntry).default([]),
  reports: z.array(reportEntry).default([]),
});

const knowledgeBaseEntry = z.object({
  title: z.string().min(1).max(300),
  assessmentType: z.enum(ASSESSMENT_TYPES),
  cweId: z.string().max(16).nullable().default(null),
  defaultSeverity: z.enum(SEVERITIES).default('MEDIUM'),
  defaultCvssVector: z.string().max(300).nullable().default(null),
  descriptionTemplate: z.string().default(''),
  impactTemplate: z.string().default(''),
  remediationTemplate: z.string().default(''),
  defaultReferences: referenceLinks.default([]),
  defaultCustomFields: z.record(z.string(), z.unknown()).default({}),
  variables: z.array(templateVariableSchema).default([]),
  tags: z.array(z.string().max(50)).default([]),
});

const reportTemplateEntry = z.object({
  name: z.string().min(1).max(300),
  assessmentType: z.enum(ASSESSMENT_TYPES).nullable().default(null),
  sectionsConfig: sectionsConfigSchema,
  headerFooterConfig: headerFooterConfigSchema,
  isDefault: z.boolean().default(false),
});

export const bundleSchema = z.object({
  kind: z.literal(BUNDLE_KIND),
  schemaVersion: z.literal(BUNDLE_SCHEMA_VERSION),
  exportedAt: isoDateTime,
  appVersion: z.string().max(40).default('unknown'),
  /** 'PROJECT' when one engagement was exported, 'INSTALL' for everything. */
  scope: z.enum(['PROJECT', 'INSTALL']).default('INSTALL'),
  projects: z.array(projectEntry).default([]),
  knowledgeBase: z.array(knowledgeBaseEntry).default([]),
  reportTemplates: z.array(reportTemplateEntry).default([]),
});

export type Bundle = z.infer<typeof bundleSchema>;
export type BundleProject = z.infer<typeof projectEntry>;
export type BundleFinding = z.infer<typeof findingEntry>;
export type BundleEvidence = z.infer<typeof evidenceEntry>;
export type BundleKnowledgeBaseEntry = z.infer<typeof knowledgeBaseEntry>;

export interface BundleSummary {
  scope: Bundle['scope'];
  exportedAt: string;
  appVersion: string;
  projects: number;
  findings: number;
  evidence: number;
  reports: number;
  knowledgeBase: number;
  reportTemplates: number;
}

export function summariseBundle(bundle: Bundle): BundleSummary {
  return {
    scope: bundle.scope,
    exportedAt: bundle.exportedAt,
    appVersion: bundle.appVersion,
    projects: bundle.projects.length,
    findings: bundle.projects.reduce((total, project) => total + project.findings.length, 0),
    evidence: bundle.projects.reduce(
      (total, project) =>
        total +
        project.evidence.length +
        project.findings.reduce((inner, finding) => inner + finding.evidence.length, 0),
      0,
    ),
    reports: bundle.projects.reduce((total, project) => total + project.reports.length, 0),
    knowledgeBase: bundle.knowledgeBase.length,
    reportTemplates: bundle.reportTemplates.length,
  };
}

/**
 * Names a file safely inside the archive. The stored path from the database is not
 * reused: it would put an attacker-influenced relative path into a zip that some other
 * tool may extract with a naive unzipper.
 */
export function bundleUploadName(index: number, extension: string): string {
  const safe = extension.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
  return `${BUNDLE_UPLOAD_PREFIX}${String(index).padStart(5, '0')}.${safe}`;
}
