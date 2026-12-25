import { NextResponse } from 'next/server';
import { getReportBundle, markReportExported } from '@/lib/services/reports';
import { renderReportDocx } from '@/lib/report/docx';
import { exportFileName } from '@/lib/report/file-name';

/**
 * DOCX export — the format clients most often ask to receive, so it is first-class
 * rather than a fallback. `maxDuration` is raised because a report with a lot of evidence
 * spends real time embedding images.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const bundle = await getReportBundle(id);
  if (!bundle) {
    return NextResponse.json({ ok: false, error: 'Report not found' }, { status: 404 });
  }

  try {
    const buffer = await renderReportDocx(bundle);
    await markReportExported(id, 'DOCX');

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${exportFileName(bundle, 'docx')}"`,
        'Content-Length': String(buffer.byteLength),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('[export-docx]', error);
    return NextResponse.json({ ok: false, error: 'DOCX generation failed' }, { status: 500 });
  }
}
