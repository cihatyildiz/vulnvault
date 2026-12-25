import { NextResponse } from 'next/server';
import { getReportBundle, markReportExported } from '@/lib/services/reports';
import { renderReportMarkdown } from '@/lib/report/markdown';
import { exportFileName } from '@/lib/report/file-name';

/**
 * Markdown export. The plain-text deliverable, and the format the report tests assert
 * against because it is the one where a missing section is unmistakable.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const bundle = await getReportBundle(id);
  if (!bundle) {
    return NextResponse.json({ ok: false, error: 'Report not found' }, { status: 404 });
  }

  const markdown = renderReportMarkdown(bundle);
  await markReportExported(id, 'MD');

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      // text/markdown, never text/html: the document embeds attacker-supplied strings
      // captured during testing and must not be rendered by the browser.
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="${exportFileName(bundle, 'md')}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
