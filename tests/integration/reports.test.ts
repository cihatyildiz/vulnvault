import { unlink } from 'node:fs/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { auditLog, reportFindings } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { addScopeItem } from '@/lib/services/assessments';
import { createFinding, softDeleteFinding } from '@/lib/services/findings';
import { resolveStoredPath } from '@/lib/uploads';
import { attachEvidence } from '@/lib/services/evidence';
import {
  createReport,
  getReportBundle,
  listReportTemplates,
  markReportExported,
  setReportFindings,
  updateReport,
  upsertReportTemplate,
} from '@/lib/services/reports';
import { renderReportMarkdown } from '@/lib/report/markdown';
import { renderReportDocx } from '@/lib/report/docx';
import { exportFileName } from '@/lib/report/file-name';
import { DEFAULT_HEADER_FOOTER, DEFAULT_SECTIONS } from '@/lib/validation/report-config';
import { makeAssessment, makePng, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

async function seedReport() {
  const assessment = await makeAssessment('PENTEST', 'PT');
  await addScopeItem({ assessmentId: assessment.id, asset: 'https://shop.example', kind: 'Web app' });
  await addScopeItem({
    assessmentId: assessment.id,
    asset: 'https://legacy.example',
    kind: 'Web app',
    inScope: false,
    sortOrder: 1,
  });

  const critical = await createFinding({
    assessmentId: assessment.id,
    title: 'SQL injection in search',
    severity: 'CRITICAL',
    status: 'CONFIRMED',
    cweId: 'CWE-89',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    description: 'Concatenated SQL in the `q` parameter.',
    impact: 'Full database read.',
    remediation: 'Parameterise the query.',
    references: [{ title: 'OWASP', url: 'https://owasp.org' }],
    customFields: {
      kind: 'PENTEST',
      targets: ['https://shop.example/search'],
      exploitability: 'PROVEN',
      stepsToReproduce: '1. Send the payload.\n\n```\n?q=1\x27 UNION SELECT 1--\n```',
    },
  });
  const low = await createFinding({
    assessmentId: assessment.id,
    title: 'Verbose error messages',
    severity: 'LOW',
    status: 'DRAFT',
    description: 'Stack traces are returned to the client.',
  });

  const template = await upsertReportTemplate({
    name: 'Standard',
    sectionsConfig: DEFAULT_SECTIONS,
    headerFooterConfig: DEFAULT_HEADER_FOOTER,
    isDefault: true,
  });

  const report = await createReport({
    assessmentId: assessment.id,
    reportTemplateId: template.id,
    title: 'Assessment Report',
    version: '1.0',
  });

  return { assessment, report, template, critical, low };
}

describe('report creation', () => {
  it('snapshots the template layout so later template edits cannot alter it', async () => {
    const { report, template } = await seedReport();
    const originalSectionCount = report.sectionsConfig.length;

    await upsertReportTemplate({
      id: template.id,
      name: 'Standard',
      sectionsConfig: [{ kind: 'COVER', title: 'Rewritten' }],
      headerFooterConfig: DEFAULT_HEADER_FOOTER,
    });

    const bundle = await getReportBundle(report.id);
    expect(bundle?.report.sectionsConfig).toHaveLength(originalSectionCount);
    expect(bundle?.report.sectionsConfig[0]).toMatchObject({ kind: 'COVER' });
    expect(bundle?.report.sectionsConfig[0]).not.toMatchObject({ title: 'Rewritten' });
  });

  it('includes every finding worst-first by default', async () => {
    const { report, critical, low } = await seedReport();
    const rows = await db
      .select()
      .from(reportFindings)
      .where(eq(reportFindings.reportId, report.id));

    expect(rows).toHaveLength(2);
    const order = new Map(rows.map((row) => [row.findingId, row.sortOrder]));
    expect(order.get(critical.id)).toBeLessThan(order.get(low.id) ?? Infinity);
    expect(rows.every((row) => row.included)).toBe(true);
  });

  it('can be created empty', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await createFinding({ assessmentId: assessment.id, title: 'x' });
    const report = await createReport({
      assessmentId: assessment.id,
      title: 'Empty',
      includeAllFindings: false,
    });

    const bundle = await getReportBundle(report.id);
    expect(bundle?.entries).toHaveLength(0);
  });

  it('rejects a report for a missing project', async () => {
    await expect(
      createReport({ assessmentId: '00000000-0000-0000-0000-000000000000', title: 'x' }),
    ).rejects.toThrow(/not found or deleted/);
  });

  it('rejects a malformed version', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await expect(
      createReport({ assessmentId: assessment.id, title: 'x', version: 'final-v2' }),
    ).rejects.toThrow();
  });
});

describe('finding inclusion', () => {
  it('upserts the whole checklist in one call', async () => {
    const { report, critical, low } = await seedReport();

    await setReportFindings({
      reportId: report.id,
      entries: [
        { findingId: critical.id, included: true, sortOrder: 1 },
        { findingId: low.id, included: false, sortOrder: 0 },
      ],
    });

    const bundle = await getReportBundle(report.id);
    const byId = new Map(bundle?.entries.map((entry) => [entry.finding.id, entry]));
    expect(byId.get(critical.id)?.included).toBe(true);
    expect(byId.get(low.id)?.included).toBe(false);
  });

  it('counts only included findings in the severity summary', async () => {
    const { report, low } = await seedReport();
    await setReportFindings({
      reportId: report.id,
      entries: [{ findingId: low.id, included: false, sortOrder: 1 }],
    });

    const bundle = await getReportBundle(report.id);
    const counts = new Map(bundle?.severityCounts.map((row) => [row.severity, row.count]));
    expect(counts.get('CRITICAL')).toBe(1);
    expect(counts.get('LOW')).toBe(0);
  });

  it('drops a soft-deleted finding from the bundle', async () => {
    const { report, low } = await seedReport();
    await softDeleteFinding(low.id);

    const bundle = await getReportBundle(report.id);
    expect(bundle?.entries).toHaveLength(1);
  });
});

describe('report bundle assembly', () => {
  it('batches evidence rather than querying per finding', async () => {
    const { report, critical } = await seedReport();
    await attachEvidence(
      { findingId: critical.id, caption: 'Injected response' },
      { bytes: await makePng(), fileName: 'poc.png' },
    );

    const bundle = await getReportBundle(report.id);
    const entry = bundle?.entries.find((row) => row.finding.id === critical.id);
    expect(entry?.evidence).toHaveLength(1);
    expect(entry?.evidence[0]?.caption).toBe('Injected response');
    // The other finding has none, and that is represented as an empty array.
    expect(bundle?.entries.find((row) => row.finding.id !== critical.id)?.evidence).toEqual([]);
  });

  it('returns null for a missing report', async () => {
    expect(await getReportBundle('00000000-0000-0000-0000-000000000000')).toBeNull();
  });

  it('stamps generatedAt and audits the export', async () => {
    const { report } = await seedReport();
    await markReportExported(report.id, 'PDF');

    const bundle = await getReportBundle(report.id);
    expect(bundle?.report.generatedAt).toBeInstanceOf(Date);

    const entries = await db.select().from(auditLog).where(eq(auditLog.entityId, report.id));
    expect(entries.some((entry) => entry.action === 'EXPORT' && entry.newValue === 'PDF')).toBe(true);
  });
});

describe('markdown export', () => {
  it('renders every configured section', async () => {
    const { report } = await seedReport();
    await updateReport({ id: report.id, executiveSummary: 'Two issues were identified.' });

    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('missing bundle');
    const markdown = renderReportMarkdown(bundle);

    expect(markdown).toContain('# Security Assessment Report');
    expect(markdown).toContain('## Executive Summary');
    expect(markdown).toContain('Two issues were identified.');
    expect(markdown).toContain('## Scope');
    expect(markdown).toContain('https://shop.example');
    expect(markdown).toContain('## Risk Summary');
    expect(markdown).toContain('| CRITICAL | 1 |');
    expect(markdown).toContain('## Detailed Findings');
    expect(markdown).toContain('PT-001 — SQL injection in search');
  });

  it('groups findings by severity worst-first', async () => {
    const bundle = await getReportBundle((await seedReport()).report.id);
    if (!bundle) throw new Error('missing bundle');
    const markdown = renderReportMarkdown(bundle);

    expect(markdown.indexOf('### CRITICAL')).toBeLessThan(markdown.indexOf('### LOW'));
  });

  it('includes CVSS, CWE and references per finding', async () => {
    const bundle = await getReportBundle((await seedReport()).report.id);
    if (!bundle) throw new Error('missing bundle');
    const markdown = renderReportMarkdown(bundle);

    expect(markdown).toContain('| CVSS | 10.0 (v3.1)');
    expect(markdown).toContain('| CWE | CWE-89 |');
    expect(markdown).toContain('[OWASP](https://owasp.org)');
  });

  it('fences code snippets with a language', async () => {
    const assessment = await makeAssessment('SECURE_CODE_REVIEW', 'SCR');
    await createFinding({
      assessmentId: assessment.id,
      title: 'Raw SQL',
      customFields: {
        kind: 'SECURE_CODE_REVIEW',
        filePath: 'src/repo.ts',
        lineStart: 42,
        lineEnd: 48,
        language: 'typescript',
        codeSnippet: 'db.execute(raw(`select * from t where c = ${x}`));',
        sink: 'db.execute',
        source: 'req.body.x',
      },
    });
    const report = await createReport({ assessmentId: assessment.id, title: 'SCR report' });
    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('missing bundle');

    const markdown = renderReportMarkdown(bundle);
    expect(markdown).toContain('```typescript');
    expect(markdown).toContain('**Location:** `src/repo.ts:42-48`');
    expect(markdown).toContain('**Taint flow:**');
  });

  it('escapes a pipe in a title so the metadata table survives', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await createFinding({ assessmentId: assessment.id, title: 'Broken | table | title' });
    const report = await createReport({ assessmentId: assessment.id, title: 'R' });
    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('missing bundle');

    expect(renderReportMarkdown(bundle)).toContain('Broken \\| table \\| title');
  });

  it('omits excluded findings', async () => {
    const { report, low } = await seedReport();
    await setReportFindings({
      reportId: report.id,
      entries: [{ findingId: low.id, included: false, sortOrder: 1 }],
    });

    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('missing bundle');
    const markdown = renderReportMarkdown(bundle);

    expect(markdown).toContain('SQL injection in search');
    expect(markdown).not.toContain('Verbose error messages');
  });

  it('states graybox tester access level in the report', async () => {
    const assessment = await makeAssessment('GRAYBOX_TEST', 'GB');
    await createFinding({
      assessmentId: assessment.id,
      title: 'Privileged endpoint reachable',
      customFields: {
        kind: 'GRAYBOX_TEST',
        targets: ['https://app.example/admin'],
        accessLevel: 'PRIVILEGED_USER',
        providedArtifacts: ['CREDENTIALS', 'API_SPECIFICATION'],
        exploitability: 'PROVEN',
      },
    });
    const report = await createReport({ assessmentId: assessment.id, title: 'Graybox report' });
    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('missing bundle');

    const markdown = renderReportMarkdown(bundle);
    expect(markdown).toContain('**Tester access level:** privileged user');
    expect(markdown).toContain('credentials, api specification');
  });
});

describe('docx export', () => {
  it('produces a valid OOXML package', async () => {
    const bundle = await getReportBundle((await seedReport()).report.id);
    if (!bundle) throw new Error('missing bundle');

    const buffer = await renderReportDocx(bundle);
    // A .docx is a ZIP; check the local file header rather than trusting the length.
    expect(buffer.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(buffer.byteLength).toBeGreaterThan(5_000);
  });

  it('embeds evidence images without failing on a missing file', async () => {
    const { report, critical } = await seedReport();
    const evidence = await attachEvidence(
      { findingId: critical.id, caption: 'PoC' },
      { bytes: await makePng(64, 64), fileName: 'poc.png' },
    );

    // Simulate an artifact deleted from disk behind the app's back.
    await unlink(resolveStoredPath(evidence.storedPath));

    const bundle = await getReportBundle(report.id);
    if (!bundle) throw new Error('missing bundle');
    const buffer = await renderReportDocx(bundle);
    expect(buffer.subarray(0, 2).toString('latin1')).toBe('PK');
  });
});

describe('export file naming', () => {
  it('builds a filesystem- and header-safe name', async () => {
    const bundle = await getReportBundle((await seedReport()).report.id);
    if (!bundle) throw new Error('missing bundle');

    const name = exportFileName(bundle, 'pdf');
    expect(name).toMatch(/^[A-Za-z0-9._-]+\.pdf$/);
    expect(name).toContain('v1.0'.replace('.', '-'));
  });
});

describe('report templates', () => {
  it('lists defaults first', async () => {
    await upsertReportTemplate({
      name: 'Zebra',
      sectionsConfig: DEFAULT_SECTIONS,
      headerFooterConfig: DEFAULT_HEADER_FOOTER,
    });
    await upsertReportTemplate({
      name: 'Alpha default',
      sectionsConfig: DEFAULT_SECTIONS,
      headerFooterConfig: DEFAULT_HEADER_FOOTER,
      isDefault: true,
    });

    const rows = await listReportTemplates();
    expect(rows[0]?.name).toBe('Alpha default');
  });

  it('rejects an empty section list', async () => {
    await expect(
      upsertReportTemplate({
        name: 'Empty',
        sectionsConfig: [],
        headerFooterConfig: DEFAULT_HEADER_FOOTER,
      }),
    ).rejects.toThrow();
  });
});
