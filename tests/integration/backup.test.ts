import { strFromU8, unzipSync, zipSync } from 'fflate';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { assessments, evidenceAttachments, findings } from '@/db/schema';
import { BUNDLE_DATA_ENTRY, summariseBundle } from '@/lib/backup/bundle';
import { exportBundle, readBundle, restoreBundle } from '@/lib/backup/service';
import {
  addScopeItem,
  archiveAssessment,
  createAssessment,
  getAssessment,
  listAssessments,
} from '@/lib/services/assessments';
import { attachEvidence } from '@/lib/services/evidence';
import { createFinding, listFindings, softDeleteFinding } from '@/lib/services/findings';
import { upsertTemplate, listTemplates } from '@/lib/services/knowledge-base';
import {
  createReport,
  getReportBundle,
  listReportsForAssessment,
  setReportFindings,
} from '@/lib/services/reports';
import { markBackupExported } from '@/lib/services/backup-audit';
import { auditLog } from '@/db/schema';
import { setRetention } from '@/lib/services/retention';
import { readStoredUpload } from '@/lib/uploads';
import { makeJpegWithExif, makePng, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

/** A project with the awkward parts: scope links, evidence, a report, a deleted finding. */
async function engagement() {
  const project = await createAssessment({
    title: 'Acme Q3 Assessment',
    clientOrProjectName: 'Acme Retail',
    type: 'EXTERNAL_WEB_APP',
    activityTypes: ['EXTERNAL_WEB_APP', 'THREAT_MODEL'],
    leadAssessor: 'Dana Whitfield',
    findingRefPrefix: 'ACME',
    clientContacts: [{ name: 'Priya Raman', role: 'PRIMARY', email: 'priya@acme.example' }],
  });
  const scope = await addScopeItem({
    assessmentId: project.id,
    asset: 'https://shop.acme.example',
    kind: 'Web app',
  });
  await setRetention({
    assessmentId: project.id,
    retentionUntil: '2027-03-31',
    retentionNote: 'MSA §12.3',
  });

  const sqli = await createFinding({
    assessmentId: project.id,
    title: 'SQL injection in the promo parameter',
    type: 'EXTERNAL_WEB_APP',
    severity: 'CRITICAL',
    cweId: 'CWE-89',
    description: 'The promoCode parameter is concatenated into a SQL statement.',
    impact: 'Full read of the orders database.',
    remediation: 'Parameterise the query.',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    severityOverrideReason: 'Matches the CVSS band',
    scopeItemIds: [scope.id],
  });
  const evidence = await attachEvidence(
    { findingId: sqli.id, caption: 'Proof of concept' },
    { bytes: await makePng(), fileName: 'poc.png' },
  );
  const projectEvidence = await attachEvidence(
    { assessmentId: project.id, caption: 'Scope letter' },
    { bytes: await makeJpegWithExif(), fileName: 'scope.jpg' },
  );

  const removed = await createFinding({
    assessmentId: project.id,
    title: 'Deleted before delivery',
    type: 'EXTERNAL_WEB_APP',
  });
  await softDeleteFinding(removed.id);

  const report = await createReport({
    assessmentId: project.id,
    title: 'Acme Q3 Report',
    version: '1.0',
  });
  await setReportFindings({
    reportId: report.id,
    entries: [{ findingId: sqli.id, included: true, sortOrder: 0 }],
  });

  await upsertTemplate({
    title: 'SQL Injection in {{parameter}}',
    assessmentType: 'EXTERNAL_WEB_APP',
    defaultSeverity: 'CRITICAL',
    descriptionTemplate: 'The `{{parameter}}` parameter is unsafe.',
  });

  return { project, scope, sqli, removed, evidence, projectEvidence, report };
}

/** Rewrites bundle.json inside a zip, for the tampered-bundle cases. */
function repackage(zip: Uint8Array, mutate: (bundle: Record<string, unknown>) => void): Uint8Array {
  const entries = unzipSync(zip);
  const data = entries[BUNDLE_DATA_ENTRY];
  if (!data) throw new Error('no bundle.json');
  const parsed = JSON.parse(strFromU8(data)) as Record<string, unknown>;
  mutate(parsed);
  entries[BUNDLE_DATA_ENTRY] = new TextEncoder().encode(JSON.stringify(parsed));
  return zipSync(entries);
}

describe('export', () => {
  it('describes what it contains and names the file after the project', async () => {
    const { project } = await engagement();
    const result = await exportBundle({ assessmentId: project.id });

    expect(result.fileName).toMatch(/^acme-q3-assessment-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(result.summary).toMatchObject({
      scope: 'PROJECT',
      projects: 1,
      findings: 2,
      evidence: 2,
      reports: 1,
      // The knowledge base is install-wide, so a single-project bundle omits it.
      knowledgeBase: 0,
    });
  });

  it('includes the knowledge base in an install-wide bundle', async () => {
    await engagement();
    const { summary } = await exportBundle();
    expect(summary.scope).toBe('INSTALL');
    expect(summary.knowledgeBase).toBe(1);
  });

  it('can omit evidence files, keeping the rows out too', async () => {
    const { project } = await engagement();
    const { zip, summary } = await exportBundle({ assessmentId: project.id, includeEvidence: false });
    expect(summary.evidence).toBe(0);
    expect(Object.keys(unzipSync(zip))).toEqual([BUNDLE_DATA_ENTRY]);
  });

  it('refuses to export a project that does not exist', async () => {
    await expect(
      exportBundle({ assessmentId: '00000000-0000-4000-8000-000000000000' }),
    ).rejects.toThrow(/no longer exists/i);
  });

  it('records the export in the audit trail', async () => {
    // Via the same helper the route uses, so the route stays a thin wrapper.
    const { project } = await engagement();
    const { summary } = await exportBundle({ assessmentId: project.id });
    await markBackupExported({ assessmentId: project.id, summary });

    const rows = await db.select().from(auditLog).where(eq(auditLog.entityId, project.id));
    expect(rows.some((row) => row.action === 'EXPORT' && row.field === 'backup')).toBe(true);
  });
});

describe('round trip', () => {
  it('restores a project faithfully into an empty install', async () => {
    const { project, sqli, report } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });

    // Simulate the other machine.
    await truncateAll();
    const restoreReport = await restoreBundle(zip);

    expect(restoreReport).toMatchObject({
      projects: 1,
      findings: 2,
      evidence: 2,
      reports: 1,
      evidenceSkipped: 0,
      warnings: [],
    });

    const [restored] = await listAssessments();
    if (!restored) throw new Error('project not restored');
    expect(restored.title).toBe('Acme Q3 Assessment');

    const full = await getAssessment(restored.id);
    expect(full?.clientContacts[0]?.name).toBe('Priya Raman');
    expect(full?.retentionUntil).toBe('2027-03-31');
    expect(full?.retentionNote).toBe('MSA §12.3');
    expect(full?.activities.map((row) => row.type)).toEqual([
      'EXTERNAL_WEB_APP',
      'THREAT_MODEL',
    ]);
    expect(full?.scopeItems.map((row) => row.asset)).toEqual(['https://shop.acme.example']);

    // Live findings, with severity ordering intact and the CVSS preserved.
    const live = await listFindings({ assessmentId: restored.id });
    expect(live.rows).toHaveLength(1);
    expect(live.rows[0]).toMatchObject({
      ref: sqli.ref,
      title: 'SQL injection in the promo parameter',
      severity: 'CRITICAL',
      severityRank: 5,
      cweId: 'CWE-89',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    });

    // The soft-deleted finding is still soft-deleted, not resurrected or dropped.
    const deleted = await listFindings({ assessmentId: restored.id, deleted: true });
    expect(deleted.rows.map((row) => row.title)).toEqual(['Deleted before delivery']);

    // The report came back under the restored project (its contents are checked below).
    const restoredReports = await listReportsForAssessment(restored.id);
    expect(restoredReports.map((row) => row.title)).toEqual([report.title]);
    expect(restoredReports[0]?.version).toBe('1.0');
  });

  it('restores evidence bytes that still read back from disk', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });
    await truncateAll();
    await restoreBundle(zip);

    const rows = await db.select().from(evidenceAttachments);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const { buffer } = await readStoredUpload(row.storedPath);
      expect(buffer.byteLength).toBe(row.fileSize);
      // Paths are freshly generated, never taken from the archive.
      expect(row.storedPath).toMatch(/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.(png|jpg|webp|pdf|txt)$/);
    }
  });

  it('keeps the report attached to the right finding after restore', async () => {
    const { project, sqli } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });
    await truncateAll();
    await restoreBundle(zip);

    const [restored] = await listAssessments();
    if (!restored) throw new Error('not restored');
    const [report] = await listReportsForAssessment(restored.id);
    if (!report) throw new Error('report not restored');

    const bundle = await getReportBundle(report.id);
    expect(bundle?.entries.map((entry) => entry.finding.ref)).toEqual([sqli.ref]);
    expect(bundle?.entries[0]?.included).toBe(true);
  });

  it('restores the knowledge base from an install-wide bundle', async () => {
    await engagement();
    const { zip } = await exportBundle();
    await truncateAll();
    const report = await restoreBundle(zip);
    expect(report.knowledgeBase).toBe(1);
    expect((await listTemplates({ limit: 10 })).rows.map((row) => row.title)).toEqual([
      'SQL Injection in {{parameter}}',
    ]);
  });

  it('preserves the archived state of a delivered engagement', async () => {
    const { project } = await engagement();
    await archiveAssessment(project.id);
    const { zip } = await exportBundle({ assessmentId: project.id });
    await truncateAll();
    await restoreBundle(zip);

    const [row] = await db.select().from(assessments);
    expect(row?.archivedAt).toBeInstanceOf(Date);
    expect(row?.status).toBe('ARCHIVED');
  });
});

describe('restore is additive', () => {
  it('never overwrites an existing project, and disambiguates the title', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });

    // Restore on top of the install it came from.
    await restoreBundle(zip);

    const all = await db.select().from(assessments);
    expect(all).toHaveLength(2);
    const titles = all.map((row) => row.title).sort();
    expect(titles[0]).toBe('Acme Q3 Assessment');
    expect(titles[1]).toMatch(/^Acme Q3 Assessment \(restored \d{4}-\d{2}-\d{2}\)$/);

    // The original findings are untouched.
    const originals = await db.select().from(findings).where(eq(findings.assessmentId, project.id));
    expect(originals).toHaveLength(2);
  });
});

describe('a bundle is untrusted input', () => {
  it('rejects a file that is not a zip', async () => {
    expect(() => readBundle(new TextEncoder().encode('not a zip'))).toThrow(/readable zip/i);
  });

  it('rejects a zip with no bundle.json', () => {
    const zip = zipSync({ 'notes.txt': new TextEncoder().encode('hello') });
    expect(() => readBundle(zip)).toThrow(/not a VulnVault backup/i);
  });

  it('rejects a foreign archive and a future schema version', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });

    expect(() => readBundle(repackage(zip, (bundle) => { bundle.kind = 'SOMETHING_ELSE'; }))).toThrow(
      /not a VulnVault backup/i,
    );
    expect(() => readBundle(repackage(zip, (bundle) => { bundle.schemaVersion = 99; }))).toThrow(
      /version 1.*version 99/i,
    );
  });

  it('rejects a bundle whose contents fail validation', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });
    const tampered = repackage(zip, (bundle) => {
      const projects = bundle.projects as { findings: { severity: string }[] }[];
      const finding = projects[0]?.findings[0];
      if (finding) finding.severity = 'CATASTROPHIC';
    });
    expect(() => readBundle(tampered)).toThrow(/failed validation/i);
  });

  it('re-sniffs evidence, so a disguised payload is refused rather than stored', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });

    // Swap a PNG for an SVG while leaving the metadata claiming image/png.
    const entries = unzipSync(zip);
    const target = Object.keys(entries).find((name) => name.startsWith('uploads/'));
    if (!target) throw new Error('no evidence entry');
    entries[target] = new TextEncoder().encode('<svg onload="alert(1)"></svg>');

    await truncateAll();
    const report = await restoreBundle(zipSync(entries));

    expect(report.evidenceSkipped).toBe(1);
    expect(report.warnings.join(' ')).toMatch(/rejected/i);
    // The good file still restored; nothing markup-shaped reached the store.
    expect(report.evidence).toBe(1);
    const stored = await db.select().from(evidenceAttachments);
    expect(stored.map((row) => row.mimeType)).not.toContain('image/svg+xml');
  });

  it('warns when an evidence file is missing from the archive', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });
    const entries = unzipSync(zip);
    for (const name of Object.keys(entries)) {
      if (name.startsWith('uploads/')) delete entries[name];
    }

    await truncateAll();
    const report = await restoreBundle(zipSync(entries));
    expect(report.evidenceSkipped).toBe(2);
    expect(report.evidence).toBe(0);
    // The findings themselves still restored.
    expect(report.findings).toBe(2);
  });

  it('notices a checksum that does not match the bytes', async () => {
    const { project } = await engagement();
    const { zip } = await exportBundle({ assessmentId: project.id });
    const tampered = repackage(zip, (bundle) => {
      const projects = bundle.projects as { findings: { evidence: { sha256: string }[] }[] }[];
      const item = projects[0]?.findings[0]?.evidence[0];
      if (item) item.sha256 = 'f'.repeat(64);
    });

    await truncateAll();
    const report = await restoreBundle(tampered);
    expect(report.warnings.join(' ')).toMatch(/checksum/i);
  });
});

describe('bundle summary', () => {
  it('counts across projects', async () => {
    await engagement();
    const { zip } = await exportBundle();
    const { bundle } = readBundle(zip);
    expect(summariseBundle(bundle)).toMatchObject({ projects: 1, findings: 2, evidence: 2 });
  });
});
