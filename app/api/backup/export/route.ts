import { NextResponse } from 'next/server';
import { exportBundle } from '@/lib/backup/service';
import { markBackupExported } from '@/lib/services/backup-audit';

/**
 * Streams a backup zip. A Route Handler rather than a Server Action because the response
 * is a file download, which actions cannot produce.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const assessmentId = url.searchParams.get('assessment');
  const includeEvidence = url.searchParams.get('evidence') !== '0';

  try {
    const { zip, fileName, summary } = await exportBundle(
      { assessmentId: assessmentId ?? undefined, includeEvidence },
      undefined,
    );
    await markBackupExported({ assessmentId, summary });

    return new NextResponse(new Uint8Array(zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': String(zip.byteLength),
        // The bundle is client-confidential; never let a proxy or the browser keep it.
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('[backup:export]', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Export failed' },
      { status: 400 },
    );
  }
}
