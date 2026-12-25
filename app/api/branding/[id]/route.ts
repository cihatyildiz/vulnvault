import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { deleteBrandingAsset, getBrandingAsset } from '@/lib/services/branding';
import { readStoredUpload, sanitizeDownloadName, UploadRejected } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Serves a logo by id, never by path — the same rule the evidence route follows: only
 * files this application deliberately recorded are readable, so a path traversal has
 * nothing to reach. The response carries the stored sniffed mime type with `nosniff` and
 * a sandbox CSP, so an image that later turns out to be something else cannot execute.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  try {
    const row = await getBrandingAsset(id);
    if (!row) return NextResponse.json({ ok: false, error: 'Not found' }, { status: 404 });

    const { buffer } = await readStoredUpload(row.storedPath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': row.mimeType,
        'Content-Length': String(buffer.byteLength),
        'Content-Disposition': `inline; filename="${sanitizeDownloadName(row.originalFileName, 'png')}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox; style-src 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    if (error instanceof UploadRejected) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    }
    console.error('[branding.GET]', error);
    return NextResponse.json({ ok: false, error: 'Read failed' }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  try {
    await deleteBrandingAsset(id);
    revalidatePath('/report-templates');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Delete failed' },
      { status: 400 },
    );
  }
}
