import { NextResponse } from 'next/server';
import { getReportBundle, markReportExported } from '@/lib/services/reports';
import { renderReportPdf } from '@/lib/report/pdf';
import { exportFileName } from '@/lib/report/file-name';

/**
 * PDF export. Renders `/reports/[id]/preview` in Chromium with JavaScript disabled and
 * every non-loopback request aborted, so a finding that references an attacker-controlled
 * URL cannot turn an export into an outbound beacon. Blocked URLs are returned in a header
 * rather than silently dropped. `maxDuration` covers a large report on a cold browser.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const bundle = await getReportBundle(id);
  if (!bundle) {
    return NextResponse.json({ ok: false, error: 'Report not found' }, { status: 404 });
  }

  try {
    const { bytes, blockedRequests, pageCount } = await renderReportPdf(
      id,
      bundle.report.headerFooterConfig,
      bundle.report.title,
    );
    await markReportExported(id, 'PDF');

    if (blockedRequests.length > 0) {
      // Surfaced in the response headers and the log so an assessor can see that a
      // finding referenced an external resource which was deliberately not fetched.
      console.warn(
        `[export-pdf] blocked ${blockedRequests.length} non-loopback request(s):`,
        blockedRequests.slice(0, 20),
      );
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${exportFileName(bundle, 'pdf')}"`,
        'Content-Length': String(bytes.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'X-VulnVault-Pages': String(pageCount),
        'X-VulnVault-Blocked-Requests': String(blockedRequests.length),
      },
    });
  } catch (error) {
    console.error('[export-pdf]', error);
    return NextResponse.json(
      { ok: false, error: 'PDF generation failed. Is the dev server reachable on APP_BASE_URL?' },
      { status: 500 },
    );
  }
}
