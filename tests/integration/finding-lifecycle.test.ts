import { beforeEach, describe, expect, it } from 'vitest';
import { getAssessment, updateAssessment } from '@/lib/services/assessments';
import {
  createFinding,
  deletedFindingCount,
  listFindings,
  restoreFinding,
  softDeleteFinding,
} from '@/lib/services/findings';
import { createReport, getReportBundle, setReportFindings } from '@/lib/services/reports';
import { makeAssessment, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

describe('soft delete and restore', () => {
  it('lists deleted findings separately and counts them', async () => {
    const project = await makeAssessment('PENTEST', 'PT');
    const kept = await createFinding({ assessmentId: project.id, title: 'Kept' });
    const removed = await createFinding({ assessmentId: project.id, title: 'Deleted by mistake' });

    await softDeleteFinding(removed.id);

    const live = await listFindings({ assessmentId: project.id });
    expect(live.rows.map((row) => row.id)).toEqual([kept.id]);
    expect(live.total).toBe(1);

    const deleted = await listFindings({ assessmentId: project.id, deleted: true });
    expect(deleted.rows.map((row) => row.id)).toEqual([removed.id]);
    expect(deleted.rows[0]?.deletedAt).toBeInstanceOf(Date);
    expect(await deletedFindingCount(project.id)).toBe(1);
  });

  it('returns a restored finding to the working list', async () => {
    const project = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({ assessmentId: project.id, title: 'Back again' });
    await softDeleteFinding(finding.id);
    await restoreFinding(finding.id);

    const live = await listFindings({ assessmentId: project.id });
    expect(live.rows.map((row) => row.id)).toEqual([finding.id]);
    expect(await deletedFindingCount(project.id)).toBe(0);
    expect((await listFindings({ assessmentId: project.id, deleted: true })).rows).toEqual([]);
  });

  it('keeps the finding out of a report while deleted and brings it back on restore', async () => {
    const project = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Included then deleted',
      severity: 'HIGH',
    });
    const report = await createReport({ assessmentId: project.id, title: 'R', version: '1.0' });
    await setReportFindings({
      reportId: report.id,
      entries: [{ findingId: finding.id, included: true, sortOrder: 0 }],
    });

    await softDeleteFinding(finding.id);
    const without = await getReportBundle(report.id);
    expect(without?.entries.map((entry) => entry.finding.id)).not.toContain(finding.id);

    await restoreFinding(finding.id);
    const withIt = await getReportBundle(report.id);
    expect(withIt?.entries.map((entry) => entry.finding.id)).toContain(finding.id);
  });

  it('does not reuse the reference of a deleted finding', async () => {
    // The ref counter is monotonic, so a restored finding cannot collide with a new one.
    const project = await makeAssessment('PENTEST', 'PT');
    const first = await createFinding({ assessmentId: project.id, title: 'First' });
    await softDeleteFinding(first.id);
    const second = await createFinding({ assessmentId: project.id, title: 'Second' });
    await restoreFinding(first.id);

    expect(first.ref).toBe('PT-001');
    expect(second.ref).toBe('PT-002');
  });
});

describe('editing client contacts after creation', () => {
  it('replaces the contact list and keeps it available to reports', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    expect((await getAssessment(project.id))?.clientContacts).toEqual([]);

    await updateAssessment({
      id: project.id,
      clientContacts: [
        { name: 'Dana Whitfield', role: 'PRIMARY', jobTitle: 'CISO', email: 'dana@acme.example' },
      ],
    });
    expect((await getAssessment(project.id))?.clientContacts).toHaveLength(1);

    // Someone leaves and is replaced.
    await updateAssessment({
      id: project.id,
      clientContacts: [
        { name: 'Marcus Adeyemi', role: 'PRIMARY', jobTitle: 'Head of Security' },
        { name: 'Priya Raman', role: 'TECHNICAL', email: 'priya@acme.example' },
      ],
    });

    const reloaded = await getAssessment(project.id);
    expect(reloaded?.clientContacts.map((contact) => contact.name)).toEqual([
      'Marcus Adeyemi',
      'Priya Raman',
    ]);
  });

  it('still refuses an invalid contact list on the edit path', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    await expect(
      updateAssessment({
        id: project.id,
        clientContacts: [
          { name: 'A', role: 'PRIMARY' },
          { name: 'B', role: 'PRIMARY' },
        ],
      }),
    ).rejects.toThrow(/one contact/i);
    await expect(
      updateAssessment({
        id: project.id,
        clientContacts: [{ name: 'A', role: 'PRIMARY', email: 'not-an-email' }],
      }),
    ).rejects.toThrow();
  });

  it('can clear the contact list', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    await updateAssessment({
      id: project.id,
      clientContacts: [{ name: 'Dana', role: 'PRIMARY' }],
    });
    await updateAssessment({ id: project.id, clientContacts: [] });
    expect((await getAssessment(project.id))?.clientContacts).toEqual([]);
  });
});
