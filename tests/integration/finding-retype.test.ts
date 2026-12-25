import { beforeEach, describe, expect, it } from 'vitest';
import { createAssessment } from '@/lib/services/assessments';
import { attachEvidence } from '@/lib/services/evidence';
import {
  createFinding,
  getFinding,
  listFindings,
  reorderFindings,
  updateFinding,
} from '@/lib/services/findings';
import { setActivities } from '@/lib/services/project-config';
import { makeAssessment, makePng, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

/** A project scoped to activities with three different attribute shapes. */
async function mixedProject() {
  return createAssessment({
    title: 'Mixed scope review',
    clientOrProjectName: 'Acme',
    type: 'EXTERNAL_WEB_APP',
    activityTypes: ['EXTERNAL_WEB_APP', 'INTERNAL_WEB_APP', 'EXTERNAL_NETWORK', 'THREAT_MODEL'],
    leadAssessor: 'Tester',
  });
}

describe('re-typing a finding', () => {
  it('keeps the attributes when the new type shares the shape', async () => {
    // External and internal web testing both use the PENTEST attribute set.
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Reflected XSS',
      type: 'EXTERNAL_WEB_APP',
      customFields: {
        kind: 'PENTEST',
        targets: ['https://shop.example/search'],
        parameter: 'q',
        exploitability: 'PROVEN',
        stepsToReproduce: '1. Submit the payload',
      },
    });

    const updated = await updateFinding({ id: finding.id, type: 'INTERNAL_WEB_APP' });

    expect(updated.type).toBe('INTERNAL_WEB_APP');
    expect(updated.customFields).toMatchObject({
      kind: 'PENTEST',
      targets: ['https://shop.example/search'],
      parameter: 'q',
      stepsToReproduce: '1. Submit the payload',
    });
  });

  it('resets the attributes when the shape changes, leaving everything else alone', async () => {
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Actually a network issue',
      type: 'EXTERNAL_WEB_APP',
      severity: 'HIGH',
      cweId: 'CWE-89',
      description: 'Written up before the type was corrected.',
      customFields: {
        kind: 'PENTEST',
        targets: ['https://shop.example'],
        parameter: 'q',
        exploitability: 'PROVEN',
      },
    });
    const evidence = await attachEvidence(
      { findingId: finding.id, caption: 'Screenshot' },
      { bytes: await makePng(), fileName: 'poc.png' },
    );

    const updated = await updateFinding({ id: finding.id, type: 'EXTERNAL_NETWORK' });

    // The attributes are the new shape's zero value, not the old payload.
    expect(updated.customFields).toEqual({
      kind: 'NETWORK',
      hosts: [],
      protocol: 'TCP',
      cveIds: [],
      exploitability: 'PROVEN',
    });
    // Everything not shape-specific survives.
    expect(updated).toMatchObject({
      ref: finding.ref,
      title: 'Actually a network issue',
      severity: 'HIGH',
      cweId: 'CWE-89',
      description: 'Written up before the type was corrected.',
    });
    const reloaded = await getFinding(finding.id);
    expect(reloaded?.evidence.map((row) => row.id)).toEqual([evidence.id]);
  });

  it('re-derives severity when moving to the threat-matrix shape', async () => {
    // Threat-model findings take their severity from likelihood × impact, not CVSS.
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Trust boundary crossing',
      type: 'EXTERNAL_WEB_APP',
      severity: 'MEDIUM',
    });

    const updated = await updateFinding({ id: finding.id, type: 'THREAT_MODEL' });
    expect(updated.customFields).toMatchObject({
      kind: 'THREAT_MODEL',
      likelihood: 'POSSIBLE',
      impactRating: 'MODERATE',
    });
    // POSSIBLE × MODERATE is MEDIUM, which is what was already recorded.
    expect(updated.severity).toBe('MEDIUM');
    expect(updated.severityOverridden).toBe(false);
  });

  it('refuses a type the project did not select', async () => {
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'In scope',
      type: 'EXTERNAL_WEB_APP',
    });

    await expect(updateFinding({ id: finding.id, type: 'PHYSICAL' })).rejects.toThrow(
      /not in this project's scope/i,
    );
    expect((await getFinding(finding.id))?.type).toBe('EXTERNAL_WEB_APP');
  });

  it('records the change in the audit trail', async () => {
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Retyped',
      type: 'EXTERNAL_WEB_APP',
    });
    await updateFinding({ id: finding.id, type: 'EXTERNAL_NETWORK' });

    const { db } = await import('@/db/client');
    const { auditLog } = await import('@/db/schema');
    const { eq } = await import('drizzle-orm');
    const rows = await db.select().from(auditLog).where(eq(auditLog.entityId, finding.id));
    const entry = rows.find((row) => row.field === 'type');
    expect(entry?.oldValue).toBe('EXTERNAL_WEB_APP');
    expect(entry?.newValue).toBe('EXTERNAL_NETWORK');
  });

  it('lets an activity be dropped from scope after its findings are re-typed', async () => {
    // This is the point of the feature: previously the only way out was deleting them.
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Filed under the wrong activity',
      type: 'THREAT_MODEL',
    });

    await expect(
      setActivities({ assessmentId: project.id, types: ['EXTERNAL_WEB_APP'] }),
    ).rejects.toThrow(/findings of th/i);

    await updateFinding({ id: finding.id, type: 'EXTERNAL_WEB_APP' });
    await setActivities({ assessmentId: project.id, types: ['EXTERNAL_WEB_APP'] });

    expect((await getFinding(finding.id))?.type).toBe('EXTERNAL_WEB_APP');
  });

  it('accepts explicit attributes for the new shape in the same call', async () => {
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Retyped with detail',
      type: 'EXTERNAL_WEB_APP',
    });

    const updated = await updateFinding({
      id: finding.id,
      type: 'EXTERNAL_NETWORK',
      customFields: {
        kind: 'NETWORK',
        hosts: ['203.0.113.10'],
        port: 445,
        protocol: 'TCP',
        cveIds: [],
        exploitability: 'PROVEN',
      },
    });
    expect(updated.customFields).toMatchObject({ kind: 'NETWORK', hosts: ['203.0.113.10'], port: 445 });
  });

  it('rejects attributes that do not match the new type', async () => {
    const project = await mixedProject();
    const finding = await createFinding({
      assessmentId: project.id,
      title: 'Mismatched',
      type: 'EXTERNAL_WEB_APP',
    });

    await expect(
      updateFinding({
        id: finding.id,
        type: 'EXTERNAL_NETWORK',
        customFields: { kind: 'PENTEST', targets: [], exploitability: 'PROVEN' },
      }),
    ).rejects.toThrow(/customFields.kind must be NETWORK/);
  });
});

describe('manual finding order', () => {
  it('applies an explicit order and reads it back under the manual sort', async () => {
    const project = await makeAssessment('PENTEST', 'PT');
    const low = await createFinding({
      assessmentId: project.id,
      title: 'Low',
      severity: 'LOW',
    });
    const critical = await createFinding({
      assessmentId: project.id,
      title: 'Critical',
      severity: 'CRITICAL',
    });

    // Severity order puts the critical first; the assessor wants the opposite.
    expect((await listFindings({ assessmentId: project.id })).rows.map((row) => row.id)).toEqual([
      critical.id,
      low.id,
    ]);

    await reorderFindings({ assessmentId: project.id, order: [low.id, critical.id] });

    const manual = await listFindings({ assessmentId: project.id, sort: 'MANUAL' });
    expect(manual.rows.map((row) => row.id)).toEqual([low.id, critical.id]);
    // The severity sort is unaffected by the manual order.
    expect((await listFindings({ assessmentId: project.id })).rows.map((row) => row.id)).toEqual([
      critical.id,
      low.id,
    ]);
  });

  it('ignores ids belonging to another project', async () => {
    const mine = await makeAssessment('PENTEST', 'PT');
    const other = await makeAssessment('PENTEST', 'XX');
    const a = await createFinding({ assessmentId: mine.id, title: 'A' });
    const foreign = await createFinding({ assessmentId: other.id, title: 'Foreign' });

    await reorderFindings({ assessmentId: mine.id, order: [foreign.id, a.id] });

    // The foreign row keeps its own order; only this project's rows were touched.
    expect((await getFinding(foreign.id))?.sortOrder).toBe(0);
    expect((await getFinding(a.id))?.sortOrder).toBe(1);
  });
});
