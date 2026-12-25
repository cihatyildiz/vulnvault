import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { assessments, auditLog, findings } from '@/db/schema';
import {
  createFinding,
  getFinding,
  listFindings,
  reorderFindings,
  restoreFinding,
  retestFinding,
  severityBreakdown,
  softDeleteFinding,
  updateFinding,
} from '@/lib/services/findings';
import { createAssessment } from '@/lib/services/assessments';
import { makeAssessment, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

describe('finding reference minting', () => {
  it('mints sequential refs from the project prefix', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const first = await createFinding({ assessmentId: assessment.id, title: 'One' });
    const second = await createFinding({ assessmentId: assessment.id, title: 'Two' });

    expect(first.ref).toBe('PT-001');
    expect(second.ref).toBe('PT-002');
  });

  it('does not reuse a ref after a delete', async () => {
    // Reusing PT-002 would make an old report reference a different finding.
    const assessment = await makeAssessment('PENTEST', 'PT');
    await createFinding({ assessmentId: assessment.id, title: 'One' });
    const second = await createFinding({ assessmentId: assessment.id, title: 'Two' });
    await softDeleteFinding(second.id);

    const third = await createFinding({ assessmentId: assessment.id, title: 'Three' });
    expect(third.ref).toBe('PT-003');
  });

  it('keeps ref sequences independent per project', async () => {
    const a = await makeAssessment('PENTEST', 'PT');
    const b = await makeAssessment('COMPLIANCE', 'AUD');
    const one = await createFinding({ assessmentId: a.id, title: 'A' });
    const two = await createFinding({ assessmentId: b.id, title: 'B' });

    expect(one.ref).toBe('PT-001');
    expect(two.ref).toBe('AUD-001');
  });

  it('mints unique refs under concurrent creation', async () => {
    // The counter is incremented with UPDATE ... RETURNING, so parallel inserts cannot
    // collide on the unique(assessment_id, ref) index.
    const assessment = await makeAssessment('PENTEST', 'PT');
    const created = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        createFinding({ assessmentId: assessment.id, title: `Concurrent ${index}` }),
      ),
    );
    const refs = created.map((row) => row.ref);
    expect(new Set(refs).size).toBe(12);
  });

  it('refuses to create a finding under a deleted project', async () => {
    const assessment = await makeAssessment();
    await db
      .update(assessments)
      .set({ deletedAt: new Date() })
      .where(eq(assessments.id, assessment.id));
    await expect(createFinding({ assessmentId: assessment.id, title: 'x' })).rejects.toThrow(
      /not found or deleted/,
    );
  });
});

describe('finding type must be within the project scope', () => {
  it('rejects a finding whose type was not selected', async () => {
    const assessment = await createAssessment({
      title: 'Scoped review',
      clientOrProjectName: 'Client',
      type: 'PENTEST',
      activityTypes: ['PENTEST', 'THREAT_MODEL'],
      leadAssessor: 'Tester',
    });

    await expect(
      createFinding({ assessmentId: assessment.id, title: 'Audit gap', type: 'COMPLIANCE' }),
    ).rejects.toThrow(/not in this project's scope/);
  });

  it('accepts any selected type and defaults to the primary', async () => {
    const assessment = await createAssessment({
      title: 'Multi-scope review',
      clientOrProjectName: 'Client',
      type: 'PENTEST',
      activityTypes: ['PENTEST', 'GRAYBOX_TEST', 'SECURE_CODE_REVIEW'],
      leadAssessor: 'Tester',
    });

    const defaulted = await createFinding({ assessmentId: assessment.id, title: 'Default type' });
    expect(defaulted.type).toBe('PENTEST');

    const graybox = await createFinding({
      assessmentId: assessment.id,
      title: 'Graybox issue',
      type: 'GRAYBOX_TEST',
      customFields: {
        kind: 'GRAYBOX_TEST',
        targets: ['https://app.example'],
        accessLevel: 'PRIVILEGED_USER',
        providedArtifacts: ['CREDENTIALS', 'API_SPECIFICATION'],
        exploitability: 'PROVEN',
      },
    });
    expect(graybox.type).toBe('GRAYBOX_TEST');
    expect(graybox.customFields.kind).toBe('GRAYBOX_TEST');
  });

  it('rejects custom fields whose kind disagrees with the finding type', async () => {
    const assessment = await makeAssessment('PENTEST');
    await expect(
      createFinding({
        assessmentId: assessment.id,
        title: 'Mismatch',
        type: 'PENTEST',
        customFields: {
          kind: 'COMPLIANCE',
          framework: 'SOC2',
          controlId: 'CC6.1',
          auditStatus: 'NON_COMPLIANT',
        },
      }),
    ).rejects.toThrow(/customFields.kind must be PENTEST/);
  });
});

describe('severity persistence', () => {
  it('stores the CVSS score, version and rank alongside the vector', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'SQLi',
      severity: 'CRITICAL',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    });

    expect(finding.cvssScore).toBe('10.0');
    expect(finding.cvssVersion).toBe('3.1');
    expect(finding.severityRank).toBe(5);
    expect(finding.severityOverridden).toBe(false);
  });

  it('refuses a divergent severity with no reason, and accepts one with', async () => {
    const assessment = await makeAssessment('PENTEST');
    const vector = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H';

    await expect(
      createFinding({ assessmentId: assessment.id, title: 'x', severity: 'LOW', cvssVector: vector }),
    ).rejects.toThrow(/severityOverrideReason/);

    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'x',
      severity: 'LOW',
      cvssVector: vector,
      severityOverrideReason: 'Not reachable in production.',
    });
    expect(finding.severityOverridden).toBe(true);
    expect(finding.severityRank).toBe(2);
  });

  it('re-derives severity when only the vector changes', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'x',
      severity: 'CRITICAL',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    });

    // Downgrading the vector without changing the chosen severity must now diverge.
    await expect(
      updateFinding({ id: finding.id, cvssVector: 'CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N' }),
    ).rejects.toThrow(/severityOverrideReason/);
  });

  it('derives threat-model severity from the risk matrix', async () => {
    const assessment = await makeAssessment('THREAT_MODEL', 'TM');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'Unsigned queue messages',
      severity: 'HIGH',
      customFields: {
        kind: 'THREAT_MODEL',
        stride: ['TAMPERING'],
        likelihood: 'POSSIBLE',
        impactRating: 'SEVERE',
        mitigationStatus: 'UNMITIGATED',
      },
    });
    expect(finding.severity).toBe('HIGH');
    expect(finding.severityOverridden).toBe(false);
  });
});

describe('finding lifecycle', () => {
  it('soft-deletes and restores, hiding the row from queries in between', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'Temp' });

    await softDeleteFinding(finding.id);
    expect(await getFinding(finding.id)).toBeNull();
    expect((await listFindings({ assessmentId: assessment.id })).total).toBe(0);

    await restoreFinding(finding.id);
    expect(await getFinding(finding.id)).not.toBeNull();
    expect((await listFindings({ assessmentId: assessment.id })).total).toBe(1);
  });

  it('stamps remediatedAt when the status becomes REMEDIATED', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'Fix me' });
    expect(finding.remediatedAt).toBeNull();

    const updated = await updateFinding({ id: finding.id, status: 'REMEDIATED' });
    expect(updated.remediatedAt).toBeInstanceOf(Date);
  });

  it('records a retest outcome', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'Retest me' });

    const retested = await retestFinding({
      id: finding.id,
      retestOutcome: 'FIXED',
      retestNotes: 'Parameterised query confirmed in build 412.',
      status: 'REMEDIATED',
    });
    expect(retested.retestOutcome).toBe('FIXED');
    expect(retested.retestAt).toBeInstanceOf(Date);
    expect(retested.remediatedAt).toBeInstanceOf(Date);
  });
});

describe('audit trail', () => {
  it('records the creation and every severity change', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'Audited' });
    await updateFinding({ id: finding.id, severity: 'HIGH' });
    await updateFinding({ id: finding.id, status: 'CONFIRMED' });

    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, finding.id));

    const severityChange = entries.find((entry) => entry.field === 'severity');
    expect(severityChange?.oldValue).toBe('MEDIUM');
    expect(severityChange?.newValue).toBe('HIGH');
    expect(entries.some((entry) => entry.action === 'CREATE')).toBe(true);
    expect(entries.some((entry) => entry.field === 'status')).toBe(true);
    expect(severityChange?.actor).toBe('test-runner');
  });

  it('does not log markdown body edits', async () => {
    // Autosave fires constantly; logging bodies would bury the decisions that matter.
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'Body' });
    await updateFinding({ id: finding.id, description: 'a'.repeat(200) });

    const entries = await db.select().from(auditLog).where(eq(auditLog.entityId, finding.id));
    expect(entries.some((entry) => entry.field === 'description')).toBe(false);
  });
});

describe('listing, filtering and search', () => {
  async function seedThree() {
    const assessment = await makeAssessment('PENTEST');
    await createFinding({
      assessmentId: assessment.id,
      title: 'Reflected XSS in search',
      severity: 'HIGH',
      status: 'CONFIRMED',
      description: 'The search parameter reflects unencoded input into the response body.',
    });
    await createFinding({
      assessmentId: assessment.id,
      title: 'Weak TLS configuration',
      severity: 'LOW',
      status: 'DRAFT',
      description: 'Legacy protocol versions remain enabled on the load balancer.',
    });
    await createFinding({
      assessmentId: assessment.id,
      title: 'Unauthenticated SQL injection',
      severity: 'CRITICAL',
      status: 'CONFIRMED',
      description: 'Concatenated SQL statement reachable without a session.',
    });
    return assessment;
  }

  it('orders worst-severity first by default', async () => {
    const assessment = await seedThree();
    const { rows } = await listFindings({ assessmentId: assessment.id });
    expect(rows.map((row) => row.severity)).toEqual(['CRITICAL', 'HIGH', 'LOW']);
  });

  it('filters by severity and status', async () => {
    const assessment = await seedThree();
    const bySeverity = await listFindings({ assessmentId: assessment.id, severities: ['CRITICAL'] });
    expect(bySeverity.total).toBe(1);

    const byStatus = await listFindings({ assessmentId: assessment.id, statuses: ['CONFIRMED'] });
    expect(byStatus.total).toBe(2);
  });

  it('full-text searches titles and bodies', async () => {
    const assessment = await seedThree();
    const byTitle = await listFindings({ assessmentId: assessment.id, search: 'injection' });
    expect(byTitle.rows.map((row) => row.title)).toEqual(['Unauthenticated SQL injection']);

    // Matches on the description, and stems ("concatenated" -> "concatenate").
    const byBody = await listFindings({ assessmentId: assessment.id, search: 'concatenate' });
    expect(byBody.total).toBe(1);
  });

  it('paginates while reporting the unpaginated total', async () => {
    const assessment = await seedThree();
    const page = await listFindings({ assessmentId: assessment.id, limit: 2, offset: 0 });
    expect(page.rows).toHaveLength(2);
    expect(page.total).toBe(3);
  });

  it('aggregates a severity breakdown in the database', async () => {
    const assessment = await seedThree();
    expect(await severityBreakdown(assessment.id)).toEqual({ CRITICAL: 1, HIGH: 1, LOW: 1 });
  });
});

describe('manual reordering', () => {
  it('applies a whole reorder in one statement', async () => {
    const assessment = await makeAssessment('PENTEST');
    const a = await createFinding({ assessmentId: assessment.id, title: 'A' });
    const b = await createFinding({ assessmentId: assessment.id, title: 'B' });
    const c = await createFinding({ assessmentId: assessment.id, title: 'C' });

    await reorderFindings({ assessmentId: assessment.id, order: [c.id, a.id, b.id] });

    const { rows } = await listFindings({ assessmentId: assessment.id, sort: 'MANUAL' });
    expect(rows.map((row) => row.title)).toEqual(['C', 'A', 'B']);
  });

  it('ignores ids belonging to another project', async () => {
    const mine = await makeAssessment('PENTEST', 'PT');
    const theirs = await makeAssessment('PENTEST', 'XX');
    const a = await createFinding({ assessmentId: mine.id, title: 'Mine' });
    const foreign = await createFinding({ assessmentId: theirs.id, title: 'Theirs' });

    await reorderFindings({ assessmentId: mine.id, order: [foreign.id, a.id] });

    const untouched = await db.query.findings.findFirst({
      where: and(eq(findings.id, foreign.id)),
    });
    expect(untouched?.sortOrder).toBe(0);
  });
});
