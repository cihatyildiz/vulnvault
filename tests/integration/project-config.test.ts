import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { assessments } from '@/db/schema';
import {
  archiveAssessment,
  createAssessment,
  getAssessment,
  getProjectBoard,
  listArchivedAssessments,
  restoreAssessment,
  softDeleteAssessment,
  unarchiveAssessment,
} from '@/lib/services/assessments';
import { createFinding, retestFinding, updateFinding } from '@/lib/services/findings';
import {
  activityTypes,
  deleteVariable,
  listVariables,
  setActivities,
  upsertVariable,
  variableMap,
} from '@/lib/services/project-config';
import { createReport, getReportBundle, updateReport } from '@/lib/services/reports';
import { renderReportMarkdown } from '@/lib/report/markdown';
import { makeAssessment, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

describe('project scope selection', () => {
  it('records every selected activity at creation', async () => {
    const assessment = await createAssessment({
      title: 'Full security review',
      clientOrProjectName: 'Client',
      type: 'THREAT_MODEL',
      activityTypes: ['THREAT_MODEL', 'SECURE_CODE_REVIEW', 'GRAYBOX_TEST', 'PENTEST'],
      leadAssessor: 'Tester',
    });

    expect(await activityTypes(assessment.id)).toEqual([
      'THREAT_MODEL',
      'SECURE_CODE_REVIEW',
      'GRAYBOX_TEST',
      'PENTEST',
    ]);
  });

  it('defaults the scope to the primary type alone', async () => {
    const assessment = await makeAssessment('COMPLIANCE', 'AUD');
    expect(await activityTypes(assessment.id)).toEqual(['COMPLIANCE']);
  });

  it('rejects a primary type outside the selected activities', async () => {
    await expect(
      createAssessment({
        title: 'Inconsistent',
        clientOrProjectName: 'Client',
        type: 'COMPLIANCE',
        activityTypes: ['PENTEST', 'THREAT_MODEL'],
        leadAssessor: 'Tester',
      }),
    ).rejects.toThrow(/primary type must be one of the selected activities/i);
  });

  it('replaces the scope and moves the primary type', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await setActivities({
      assessmentId: assessment.id,
      types: ['PENTEST', 'THREAT_MODEL', 'COMPLIANCE'],
      primaryType: 'THREAT_MODEL',
    });

    const reloaded = await getAssessment(assessment.id);
    expect(reloaded?.type).toBe('THREAT_MODEL');
    expect(reloaded?.activities.map((row) => row.type)).toEqual([
      'PENTEST',
      'THREAT_MODEL',
      'COMPLIANCE',
    ]);
  });

  it('de-duplicates a repeated selection', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await setActivities({ assessmentId: assessment.id, types: ['PENTEST', 'PENTEST', 'CUSTOM'] });
    expect(await activityTypes(assessment.id)).toEqual(['PENTEST', 'CUSTOM']);
  });

  it('refuses to drop an activity that findings already use', async () => {
    // Orphaning them would leave findings whose custom-field shape matches no selected
    // activity, and which no report section would render.
    const assessment = await createAssessment({
      title: 'Review',
      clientOrProjectName: 'Client',
      type: 'PENTEST',
      activityTypes: ['PENTEST', 'THREAT_MODEL'],
      leadAssessor: 'Tester',
    });
    await createFinding({ assessmentId: assessment.id, title: 'Pentest issue', type: 'PENTEST' });

    await expect(
      setActivities({ assessmentId: assessment.id, types: ['THREAT_MODEL'] }),
    ).rejects.toThrow(/findings of that type already exist/);

    // The original selection must be intact after the refusal.
    expect(await activityTypes(assessment.id)).toEqual(['PENTEST', 'THREAT_MODEL']);
  });

  it('allows dropping an activity with no findings', async () => {
    const assessment = await createAssessment({
      title: 'Review',
      clientOrProjectName: 'Client',
      type: 'PENTEST',
      activityTypes: ['PENTEST', 'THREAT_MODEL'],
      leadAssessor: 'Tester',
    });
    await createFinding({ assessmentId: assessment.id, title: 'Pentest issue', type: 'PENTEST' });

    await setActivities({ assessmentId: assessment.id, types: ['PENTEST'] });
    expect(await activityTypes(assessment.id)).toEqual(['PENTEST']);
  });

  it('requires at least one activity', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await expect(setActivities({ assessmentId: assessment.id, types: [] })).rejects.toThrow();
  });
});

describe('project variables', () => {
  it('upserts by name rather than duplicating', async () => {
    const assessment = await makeAssessment('PENTEST');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://a.example' });
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://b.example' });

    const rows = await listVariables(assessment.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).toBe('https://b.example');
  });

  it('exposes a name/value map for template resolution', async () => {
    const assessment = await makeAssessment('PENTEST');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://a.example' });
    await upsertVariable({ assessmentId: assessment.id, name: 'parameter', value: 'q' });

    expect(await variableMap(assessment.id)).toEqual({
      target: 'https://a.example',
      parameter: 'q',
    });
  });

  it('keeps variables scoped to their project', async () => {
    const a = await makeAssessment('PENTEST', 'PT');
    const b = await makeAssessment('PENTEST', 'XX');
    await upsertVariable({ assessmentId: a.id, name: 'target', value: 'a' });
    await upsertVariable({ assessmentId: b.id, name: 'target', value: 'b' });

    expect((await variableMap(a.id)).target).toBe('a');
    expect((await variableMap(b.id)).target).toBe('b');
  });

  it('rejects a name that could not appear as a placeholder token', async () => {
    const assessment = await makeAssessment('PENTEST');
    await expect(
      upsertVariable({ assessmentId: assessment.id, name: '9bad name!', value: 'x' }),
    ).rejects.toThrow();
  });

  it('deletes a variable', async () => {
    const assessment = await makeAssessment('PENTEST');
    const row = await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'x' });
    await deleteVariable(row.id);
    expect(await listVariables(assessment.id)).toHaveLength(0);
  });

  it('cascades variables when the project row is hard-deleted', async () => {
    const assessment = await makeAssessment('PENTEST');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'x' });

    await db.delete(assessments).where(eq(assessments.id, assessment.id));

    expect(await listVariables(assessment.id)).toHaveLength(0);
  });
});

describe('dashboard rollups exclude archived projects', () => {
  it('stops counting a project’s findings once it is archived', async () => {
    // Archiving is a soft delete on the project that does not cascade to
    // findings.deleted_at, so the rollups must join and filter on the parent.
    const project = await makeAssessment('PENTEST', 'PT');
    await createFinding({
      assessmentId: project.id,
      title: 'Counted while active',
      severity: 'CRITICAL',
      status: 'CONFIRMED',
    });

    const before = await getProjectBoard();
    expect(before.cards).toHaveLength(1);
    expect(before.totals.severityCounts.find((row) => row.severity === 'CRITICAL')?.count).toBe(1);
    expect(before.totals.open).toBe(1);

    await softDeleteAssessment(project.id);

    const after = await getProjectBoard();
    expect(after.cards).toHaveLength(0);
    expect(after.totals.severityCounts.find((row) => row.severity === 'CRITICAL')?.count).toBe(0);
    expect(after.totals.open).toBe(0);
    expect(after.totals.resolved).toBe(0);

    // Restoring the project brings its findings back into the rollup.
    await restoreAssessment(project.id);
    const restored = await getProjectBoard();
    expect(restored.totals.severityCounts.find((row) => row.severity === 'CRITICAL')?.count).toBe(1);
  });

  it('keeps counting other projects when one is archived', async () => {
    const archived = await makeAssessment('PENTEST', 'PT');
    const active = await makeAssessment('PENTEST', 'XX');
    await createFinding({ assessmentId: archived.id, title: 'Gone', severity: 'HIGH' });
    await createFinding({ assessmentId: active.id, title: 'Stays', severity: 'HIGH' });

    await softDeleteAssessment(archived.id);

    const summary = await getProjectBoard();
    expect(summary.totals.severityCounts.find((row) => row.severity === 'HIGH')?.count).toBe(1);
  });
});

describe('archiving a project', () => {
  it('closes the project: read-only findings, out of the active list and rollups', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Found before archiving',
      severity: 'HIGH',
    });

    await archiveAssessment(project.id);

    // Out of the active list and the dashboard counts, into the archived list.
    const summary = await getProjectBoard();
    expect(summary.cards.map((card) => card.assessment.id)).not.toContain(project.id);
    expect(summary.totals.severityCounts.find((row) => row.severity === 'HIGH')?.count).toBe(0);
    expect(summary.archivedCount).toBe(1);
    expect((await listArchivedAssessments()).map((row) => row.id)).toContain(project.id);

    // Read-only: no new findings, no edits, no scope changes.
    await expect(
      createFinding({ assessmentId: project.id, title: 'Too late' }),
    ).rejects.toThrow(/archived/i);
    await expect(updateFinding({ id: finding.id, title: 'Renamed' })).rejects.toThrow(/archived/i);
    await expect(
      setActivities({ assessmentId: project.id, types: ['EXTERNAL_NETWORK'] }),
    ).rejects.toThrow(/archived/i);

    // Reopening restores the working state.
    await unarchiveAssessment(project.id);
    const reopened = await getProjectBoard();
    expect(reopened.cards.map((card) => card.assessment.id)).toContain(project.id);
    expect(reopened.archivedCount).toBe(0);
    await expect(updateFinding({ id: finding.id, title: 'Renamed' })).resolves.toMatchObject({
      title: 'Renamed',
    });
  });

  it('sets the status to ARCHIVED and stamps the date', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');

    await archiveAssessment(project.id);

    const reloaded = await getAssessment(project.id);
    expect(reloaded?.status).toBe('ARCHIVED');
    expect(reloaded?.archivedAt).toBeInstanceOf(Date);
  });

  it('refuses to archive twice', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    await archiveAssessment(project.id);
    await expect(archiveAssessment(project.id)).rejects.toThrow(/not found/);
  });

  it('keeps reports on an archived project readable and exportable', async () => {
    // Archiving must not take the deliverable away — that is the whole artifact.
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    await createFinding({ assessmentId: project.id, title: 'Delivered finding', severity: 'HIGH' });
    const report = await createReport({ assessmentId: project.id, title: 'Final', version: '1.0' });

    await archiveAssessment(project.id);

    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('bundle missing');
    expect(renderReportMarkdown(bundle)).toContain('Delivered finding');
  });
});

describe('client contacts', () => {
  it('stores contacts on the project and exposes them to the report', async () => {
    const project = await createAssessment({
      title: 'With contacts',
      clientOrProjectName: 'Acme',
      type: 'EXTERNAL_WEB_APP',
      leadAssessor: 'Tester',
      clientContacts: [
        {
          name: 'Dana Whitfield',
          role: 'PRIMARY',
          jobTitle: 'CISO',
          email: 'dana@acme.example',
          phone: '+44 20 7946 0102',
        },
        { name: 'Marcus Adeyemi', role: 'TECHNICAL', email: 'marcus@acme.example' },
      ],
    });

    const reloaded = await getAssessment(project.id);
    expect(reloaded?.clientContacts).toHaveLength(2);
    expect(reloaded?.clientContacts[0]?.name).toBe('Dana Whitfield');
  });

  it('rejects an invalid email and more than one primary contact', async () => {
    const base = {
      title: 'Bad contacts',
      clientOrProjectName: 'Acme',
      type: 'EXTERNAL_WEB_APP' as const,
      leadAssessor: 'Tester',
    };

    await expect(
      createAssessment({
        ...base,
        clientContacts: [{ name: 'A', role: 'PRIMARY', email: 'not-an-email' }],
      }),
    ).rejects.toThrow();

    await expect(
      createAssessment({
        ...base,
        clientContacts: [
          { name: 'A', role: 'PRIMARY' },
          { name: 'B', role: 'PRIMARY' },
        ],
      }),
    ).rejects.toThrow(/one contact/i);
  });

  it('renders a contacts table and addresses the cover to the primary contact', async () => {
    const project = await createAssessment({
      title: 'Contact report',
      clientOrProjectName: 'Acme',
      type: 'EXTERNAL_WEB_APP',
      leadAssessor: 'Tester',
      clientContacts: [
        { name: 'Dana Whitfield', role: 'PRIMARY', jobTitle: 'CISO', email: 'dana@acme.example' },
        { name: 'Marcus Adeyemi', role: 'TECHNICAL', phone: '+44 20 7946 0110' },
      ],
    });
    await createFinding({ assessmentId: project.id, title: 'A finding' });
    const report = await createReport({ assessmentId: project.id, title: 'R', version: '1.0' });

    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('bundle missing');
    const markdown = renderReportMarkdown(bundle);

    expect(markdown).toContain('**Prepared for:** Dana Whitfield — CISO — dana@acme.example');
    expect(markdown).toContain('## Contacts and Distribution');
    expect(markdown).toContain('| Dana Whitfield, CISO | Primary contact | dana@acme.example |');
    expect(markdown).toContain('Marcus Adeyemi');
    expect(markdown).toContain('Technical contact');
  });

  it('omits the contacts section when there are none', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    await createFinding({ assessmentId: project.id, title: 'A finding' });
    const report = await createReport({ assessmentId: project.id, title: 'R', version: '1.0' });

    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('bundle missing');
    const markdown = renderReportMarkdown(bundle);
    expect(markdown).not.toContain('Contacts and Distribution');
    expect(markdown).not.toContain('Prepared for');
  });
});

describe('project board', () => {
  it('reports per-project findings, retest queue and latest report', async () => {
    const alpha = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    const beta = await makeAssessment('EXTERNAL_NETWORK', 'ENT');

    await createFinding({ assessmentId: alpha.id, title: 'Critical', severity: 'CRITICAL' });
    await createFinding({ assessmentId: alpha.id, title: 'High', severity: 'HIGH' });
    const fixed = await createFinding({
      assessmentId: alpha.id,
      title: 'Client says fixed',
      severity: 'MEDIUM',
    });
    await updateFinding({ id: fixed.id, status: 'REMEDIATED' });

    const verified = await createFinding({
      assessmentId: alpha.id,
      title: 'Already verified',
      severity: 'LOW',
    });
    await updateFinding({ id: verified.id, status: 'REMEDIATED' });
    await retestFinding({ id: verified.id, retestOutcome: 'FIXED' });

    await createFinding({ assessmentId: beta.id, title: 'Network issue', severity: 'HIGH' });

    const report = await createReport({
      assessmentId: alpha.id,
      title: 'Alpha report',
      version: '1.0',
    });
    await updateReport({ id: report.id, status: 'FINAL' });

    const board = await getProjectBoard();
    const byId = new Map(board.cards.map((card) => [card.assessment.id, card]));

    const alphaCard = byId.get(alpha.id);
    expect(alphaCard?.stats.total).toBe(4);
    expect(alphaCard?.stats.open).toBe(2);
    expect(alphaCard?.stats.resolved).toBe(2);
    // Only the one the client reported fixed but nobody has verified.
    expect(alphaCard?.stats.awaitingRetest).toBe(1);
    expect(
      alphaCard?.stats.severityCounts.find((row) => row.severity === 'CRITICAL')?.count,
    ).toBe(1);
    expect(alphaCard?.latestReport).toMatchObject({ version: '1.0', status: 'FINAL' });
    expect(alphaCard?.activities).toEqual(['EXTERNAL_WEB_APP']);

    // Counts do not bleed between projects.
    const betaCard = byId.get(beta.id);
    expect(betaCard?.stats.total).toBe(1);
    expect(betaCard?.stats.awaitingRetest).toBe(0);
    expect(betaCard?.latestReport).toBeNull();

    // Portfolio totals are the sum of the cards.
    expect(board.totals.total).toBe(5);
    expect(board.totals.awaitingRetest).toBe(1);
    expect(board.activeCount).toBe(2);
  });

  it('always returns a full severity row set so cards line up', async () => {
    await makeAssessment('EXTERNAL_WEB_APP', 'EWA');

    const board = await getProjectBoard();
    expect(board.cards[0]?.stats.severityCounts.map((row) => row.severity)).toEqual([
      'CRITICAL',
      'HIGH',
      'MEDIUM',
      'LOW',
      'INFORMATIONAL',
    ]);
    expect(board.cards[0]?.stats.severityCounts.every((row) => row.count === 0)).toBe(true);
  });

  it('separates the archived view from the active view', async () => {
    const active = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    const closed = await makeAssessment('INTERNAL_NETWORK', 'INT');
    await archiveAssessment(closed.id);

    const activeBoard = await getProjectBoard();
    expect(activeBoard.cards.map((card) => card.assessment.id)).toEqual([active.id]);
    expect(activeBoard.activeCount).toBe(1);
    expect(activeBoard.archivedCount).toBe(1);

    const archivedBoard = await getProjectBoard({ archived: true });
    expect(archivedBoard.cards.map((card) => card.assessment.id)).toEqual([closed.id]);
    // Both counts are reported regardless of which view was requested.
    expect(archivedBoard.activeCount).toBe(1);
  });
});
