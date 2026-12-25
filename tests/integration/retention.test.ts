import { access, unlink } from 'node:fs/promises';
import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { assessments, auditLog, evidenceAttachments, findings, reports, vulnerabilityTemplates } from '@/db/schema';
import { archiveAssessment, getAssessment, softDeleteAssessment } from '@/lib/services/assessments';
import { attachEvidence } from '@/lib/services/evidence';
import { createFinding } from '@/lib/services/findings';
import { createTemplateFromFinding } from '@/lib/services/knowledge-base';
import { createReport } from '@/lib/services/reports';
import {
  countOverdueRetention,
  listPurgeLog,
  listRetention,
  purgeAssessment,
  purgePreview,
  retentionState,
  setRetention,
} from '@/lib/services/retention';
import { resolveStoredPath } from '@/lib/uploads';
import { makeAssessment, makePng, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

const exists = (path: string) => access(path).then(() => true, () => false);

/** A closed engagement with everything a purge has to reach. */
async function closedEngagement() {
  const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
  const finding = await createFinding({
    assessmentId: project.id,
    title: 'Stored XSS in the profile page',
    severity: 'HIGH',
  });
  const evidence = await attachEvidence(
    { findingId: finding.id, caption: 'PoC screenshot' },
    { bytes: await makePng(), fileName: 'poc.png' },
  );
  const projectEvidence = await attachEvidence(
    { assessmentId: project.id, caption: 'Scope letter' },
    { bytes: await makePng(), fileName: 'scope.png' },
  );
  const report = await createReport({ assessmentId: project.id, title: 'Final', version: '1.0' });
  const { template } = await createTemplateFromFinding({
    findingId: finding.id,
    title: 'Stored XSS (template)',
  });
  await archiveAssessment(project.id);
  return { project, finding, evidence, projectEvidence, report, template };
}

describe('retention state', () => {
  it('classifies a date relative to today', () => {
    expect(retentionState(null, '2026-09-05')).toBe('NONE');
    expect(retentionState('2026-09-04', '2026-09-05')).toBe('OVERDUE');
    expect(retentionState('2026-09-05', '2026-09-05')).toBe('DUE_SOON');
    expect(retentionState('2026-10-05', '2026-09-05')).toBe('DUE_SOON');
    expect(retentionState('2026-10-06', '2026-09-05')).toBe('SCHEDULED');
  });
});

describe('setting retention', () => {
  it('stores the date and its source, and audits the change', async () => {
    const project = await makeAssessment('PENTEST');
    await setRetention({
      assessmentId: project.id,
      retentionUntil: '2027-01-31',
      retentionNote: 'MSA §12.3 — 90 days after delivery',
    });

    const reloaded = await getAssessment(project.id);
    expect(reloaded?.retentionUntil).toBe('2027-01-31');
    expect(reloaded?.retentionNote).toBe('MSA §12.3 — 90 days after delivery');

    const trail = await db.select().from(auditLog).where(eq(auditLog.entityId, project.id));
    expect(trail.some((entry) => entry.field === 'retentionUntil')).toBe(true);
  });

  it('works on an archived project — that is when the clock usually starts', async () => {
    const project = await makeAssessment('PENTEST');
    await archiveAssessment(project.id);
    await expect(
      setRetention({ assessmentId: project.id, retentionUntil: '2027-01-31' }),
    ).resolves.toMatchObject({ retentionUntil: '2027-01-31' });
  });

  it('can be cleared', async () => {
    const project = await makeAssessment('PENTEST');
    await setRetention({ assessmentId: project.id, retentionUntil: '2027-01-31' });
    await setRetention({ assessmentId: project.id, retentionUntil: null });
    expect((await getAssessment(project.id))?.retentionUntil).toBeNull();
  });
});

describe('purge', () => {
  it('refuses an active project', async () => {
    const project = await makeAssessment('PENTEST');
    await expect(
      purgeAssessment({ id: project.id, confirmTitle: project.title, reason: 'test' }),
    ).rejects.toThrow(/archive the project first/i);
    expect((await purgePreview(project.id)).refusal).toMatch(/archive/i);
  });

  it('refuses a confirmation that does not match the title', async () => {
    const { project } = await closedEngagement();
    await expect(
      purgeAssessment({ id: project.id, confirmTitle: 'wrong title', reason: 'MSA §12.3' }),
    ).rejects.toThrow(/does not match/i);
    // Nothing happened.
    expect(await getAssessment(project.id)).not.toBeNull();
  });

  it('requires a reason for the record', async () => {
    const { project } = await closedEngagement();
    await expect(
      purgeAssessment({ id: project.id, confirmTitle: project.title, reason: '' }),
    ).rejects.toThrow();
  });

  it('previews exactly what will go, and which templates stay', async () => {
    const { project, template } = await closedEngagement();
    const preview = await purgePreview(project.id);
    expect(preview.refusal).toBeNull();
    expect(preview.counts).toEqual({ findings: 1, evidence: 2, reports: 1 });
    expect(preview.templatesKept).toEqual([{ id: template.id, title: template.title }]);
  });

  it('removes the rows, the files, and the audit trail, and leaves a purge record', async () => {
    const { project, finding, evidence, projectEvidence, report, template } =
      await closedEngagement();
    const files = [evidence, projectEvidence].map((row) => resolveStoredPath(row.storedPath));
    for (const file of files) expect(await exists(file)).toBe(true);

    const record = await purgeAssessment({
      id: project.id,
      confirmTitle: project.title,
      reason: 'MSA §12.3 — 90 days after report delivery',
    });

    // Rows.
    expect(await db.select().from(assessments).where(eq(assessments.id, project.id))).toEqual([]);
    expect(await db.select().from(findings).where(eq(findings.id, finding.id))).toEqual([]);
    expect(await db.select().from(reports).where(eq(reports.id, report.id))).toEqual([]);
    expect(
      await db
        .select()
        .from(evidenceAttachments)
        .where(inArray(evidenceAttachments.id, [evidence.id, projectEvidence.id])),
    ).toEqual([]);

    // Files.
    for (const file of files) expect(await exists(file)).toBe(false);

    // Audit trail for every deleted entity.
    const remaining = await db
      .select()
      .from(auditLog)
      .where(inArray(auditLog.entityId, [project.id, finding.id, report.id, evidence.id, projectEvidence.id]));
    expect(remaining).toEqual([]);

    // The template survives, detached from the finding that no longer exists.
    const [kept] = await db
      .select()
      .from(vulnerabilityTemplates)
      .where(eq(vulnerabilityTemplates.id, template.id));
    expect(kept?.deletedAt).toBeNull();
    expect(kept?.createdFromFindingId).toBeNull();

    // The record is the only trace, and says what happened.
    expect(record).toMatchObject({
      assessmentId: project.id,
      title: project.title,
      clientOrProjectName: 'Fixture Client',
      reason: 'MSA §12.3 — 90 days after report delivery',
      findingCount: 1,
      evidenceCount: 2,
      reportCount: 1,
      filesRemoved: 2,
      filesMissing: 0,
    });
    expect(record.auditEntryCount).toBeGreaterThan(0);
    expect((await listPurgeLog()).map((row) => row.id)).toEqual([record.id]);
  });

  it('counts a file already missing from disk without failing', async () => {
    const { project, evidence } = await closedEngagement();
    await unlink(resolveStoredPath(evidence.storedPath));

    const record = await purgeAssessment({
      id: project.id,
      confirmTitle: project.title,
      reason: 'test',
    });
    expect(record.filesRemoved).toBe(1);
    expect(record.filesMissing).toBe(1);
  });

  it('purges a project that was soft-deleted from the dashboard', async () => {
    const project = await makeAssessment('PENTEST');
    await createFinding({ assessmentId: project.id, title: 'Hidden but stored' });
    await softDeleteAssessment(project.id);

    await purgeAssessment({ id: project.id, confirmTitle: project.title, reason: 'test' });
    expect(await db.select().from(assessments).where(eq(assessments.id, project.id))).toEqual([]);
  });
});

describe('retention listing', () => {
  it('lists every stored project, overdue first, including soft-deleted ones', async () => {
    const overdue = await makeAssessment('PENTEST', 'A');
    await setRetention({ assessmentId: overdue.id, retentionUntil: '2020-01-01' });
    const soon = await makeAssessment('PENTEST', 'B');
    await setRetention({ assessmentId: soon.id, retentionUntil: '2099-01-01' });
    const none = await makeAssessment('PENTEST', 'C');
    const hidden = await makeAssessment('PENTEST', 'D');
    await createFinding({ assessmentId: hidden.id, title: 'x' });
    await softDeleteAssessment(hidden.id);

    const rows = await listRetention();
    expect(rows.map((row) => row.assessment.id).slice(0, 2)).toEqual([overdue.id, soon.id]);
    expect(rows.map((row) => row.assessment.id)).toContain(none.id);
    expect(rows.find((row) => row.assessment.id === overdue.id)?.state).toBe('OVERDUE');
    expect(rows.find((row) => row.assessment.id === soon.id)?.state).toBe('SCHEDULED');

    const hiddenRow = rows.find((row) => row.assessment.id === hidden.id);
    expect(hiddenRow?.assessment.deletedAt).toBeInstanceOf(Date);
    expect(hiddenRow?.findingCount).toBe(1);
    expect(hiddenRow?.refusal).toBeNull();
    // Active projects cannot be purged from the list either.
    expect(rows.find((row) => row.assessment.id === none.id)?.refusal).toMatch(/archive/i);

    expect(await countOverdueRetention()).toBe(1);
  });
});
