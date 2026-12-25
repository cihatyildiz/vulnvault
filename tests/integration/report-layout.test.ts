import { beforeEach, describe, expect, it } from 'vitest';
import { createAssessment } from '@/lib/services/assessments';
import { createFinding } from '@/lib/services/findings';
import {
  createReport,
  getReport,
  getReportTemplate,
  listReportTemplates,
  softDeleteReportTemplate,
  updateReport,
  upsertReportTemplate,
} from '@/lib/services/reports';
import { deleteBrandingAsset, listBrandingAssets, storeBrandingAsset } from '@/lib/services/branding';
import { renderReportDocx } from '@/lib/report/docx';
import { getReportBundle } from '@/lib/services/reports';
import { DEFAULT_HEADER_FOOTER, DEFAULT_SECTIONS } from '@/lib/validation/report-config';
import { readStoredUpload } from '@/lib/uploads';
import { makeAssessment, makePng, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

const LAYOUT = {
  name: 'Standard external',
  sectionsConfig: DEFAULT_SECTIONS,
  headerFooterConfig: DEFAULT_HEADER_FOOTER,
};

describe('report layouts', () => {
  it('stores a reordered section list verbatim', async () => {
    // The order is the document's order, so it must round-trip exactly.
    const reordered = [
      { kind: 'COVER' as const, title: 'Report' },
      {
        kind: 'FINDINGS' as const,
        title: 'Findings',
        includeEvidence: false,
        groupBy: 'STATUS' as const,
        pageBreakBetweenFindings: false,
      },
      { kind: 'EXEC_SUMMARY' as const, title: 'Summary' },
      { kind: 'CUSTOM_PROSE' as const, title: 'Caveats', body: 'Testing was time-boxed.' },
    ];

    const template = await upsertReportTemplate({ ...LAYOUT, sectionsConfig: reordered });
    const reloaded = await getReportTemplate(template.id);
    expect(reloaded?.sectionsConfig).toEqual(reordered);
  });

  it('moves the default flag rather than allowing two defaults', async () => {
    const first = await upsertReportTemplate({ ...LAYOUT, name: 'First', isDefault: true });
    const second = await upsertReportTemplate({ ...LAYOUT, name: 'Second', isDefault: true });

    const templates = await listReportTemplates();
    expect(templates.filter((row) => row.isDefault).map((row) => row.id)).toEqual([second.id]);
    expect((await getReportTemplate(first.id))?.isDefault).toBe(false);
    // The default sorts first, which is what the creation dialog offers.
    expect(templates[0]?.id).toBe(second.id);
  });

  it('updates an existing layout in place', async () => {
    const template = await upsertReportTemplate(LAYOUT);
    await upsertReportTemplate({ ...LAYOUT, id: template.id, name: 'Renamed' });
    expect((await getReportTemplate(template.id))?.name).toBe('Renamed');
    expect(await listReportTemplates()).toHaveLength(1);
  });

  it('soft-deletes a layout and clears its default flag', async () => {
    const template = await upsertReportTemplate({ ...LAYOUT, isDefault: true });
    await softDeleteReportTemplate(template.id);
    expect(await listReportTemplates()).toEqual([]);
    expect(await getReportTemplate(template.id)).toBeNull();
    await expect(softDeleteReportTemplate(template.id)).rejects.toThrow();
  });

  it('never changes a report that was already created from the layout', async () => {
    // The invariant that makes a delivered document trustworthy.
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    const template = await upsertReportTemplate(LAYOUT);
    const report = await createReport({
      assessmentId: project.id,
      reportTemplateId: template.id,
      title: 'Issued',
      version: '1.0',
    });

    await upsertReportTemplate({
      ...LAYOUT,
      id: template.id,
      sectionsConfig: [{ kind: 'COVER', title: 'Completely different' }],
    });

    const reloaded = await getReport(report.id);
    expect(reloaded?.sectionsConfig).toEqual(DEFAULT_SECTIONS);
  });

  it('lets one report change its own layout without touching another', async () => {
    const project = await makeAssessment('EXTERNAL_WEB_APP', 'EWA');
    const first = await createReport({ assessmentId: project.id, title: 'A', version: '1.0' });
    const second = await createReport({ assessmentId: project.id, title: 'B', version: '1.0' });

    await updateReport({
      id: first.id,
      sectionsConfig: [{ kind: 'COVER', title: 'Just a cover' }],
    });

    expect((await getReport(first.id))?.sectionsConfig).toEqual([
      { kind: 'COVER', title: 'Just a cover' },
    ]);
    expect((await getReport(second.id))?.sectionsConfig).toEqual(DEFAULT_SECTIONS);
  });

  it('refuses a layout with no sections', async () => {
    await expect(upsertReportTemplate({ ...LAYOUT, sectionsConfig: [] })).rejects.toThrow();
  });
});

describe('cover logo', () => {
  it('stores an uploaded image and serves it back from disk', async () => {
    const asset = await storeBrandingAsset({
      bytes: await makePng(120, 40),
      fileName: 'logo.png',
      label: 'Firm logo',
    });

    expect(asset).toMatchObject({ label: 'Firm logo', mimeType: 'image/png' });
    expect(asset.storedPath).toMatch(/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/);
    const { buffer } = await readStoredUpload(asset.storedPath);
    expect(buffer.byteLength).toBe(asset.fileSize);
    expect((await listBrandingAssets()).map((row) => row.id)).toEqual([asset.id]);
  });

  it('refuses a file that is not a raster image, leaving nothing on disk', async () => {
    // A PDF passes the evidence allowlist but cannot be drawn as a logo.
    const pdf = new TextEncoder().encode('%PDF-1.4\n% a tiny pdf\n');
    await expect(
      storeBrandingAsset({ bytes: pdf, fileName: 'brochure.pdf' }),
    ).rejects.toThrow(/PNG, JPEG or WebP/i);
    expect(await listBrandingAssets()).toEqual([]);
  });

  it('deleting a logo removes the file, not just the row', async () => {
    const asset = await storeBrandingAsset({ bytes: await makePng(), fileName: 'logo.png' });
    const path = asset.storedPath;
    await deleteBrandingAsset(asset.id);

    expect(await listBrandingAssets()).toEqual([]);
    await expect(readStoredUpload(path)).rejects.toThrow();
  });

  it('a report referencing a logo still exports when the logo is gone', async () => {
    // Losing the deliverable over a missing decoration would be the wrong trade.
    const project = await createAssessment({
      title: 'With branding',
      clientOrProjectName: 'Acme',
      type: 'EXTERNAL_WEB_APP',
      leadAssessor: 'Tester',
    });
    await createFinding({ assessmentId: project.id, title: 'A finding', severity: 'HIGH' });
    const asset = await storeBrandingAsset({ bytes: await makePng(), fileName: 'logo.png' });
    const report = await createReport({ assessmentId: project.id, title: 'R', version: '1.0' });
    await updateReport({
      id: report.id,
      headerFooterConfig: { ...DEFAULT_HEADER_FOOTER, logoAssetId: asset.id },
    });

    const withLogo = await getReportBundle(report.id);
    if (!withLogo) throw new Error('bundle missing');
    expect(withLogo.report.headerFooterConfig.logoAssetId).toBe(asset.id);
    const embedded = await renderReportDocx(withLogo);
    expect(embedded.byteLength).toBeGreaterThan(0);

    await deleteBrandingAsset(asset.id);
    const orphaned = await getReportBundle(report.id);
    if (!orphaned) throw new Error('bundle missing');
    const stillRenders = await renderReportDocx(orphaned);
    expect(stillRenders.byteLength).toBeGreaterThan(0);
  });
});
