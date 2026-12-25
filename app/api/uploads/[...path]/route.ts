import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { evidenceAttachments } from '@/db/schema';
import { readStoredUpload, sanitizeDownloadName, UploadRejected } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Only these render inline; everything else is forced to download. */
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * Serves a stored artifact. Three independent controls apply:
 *
 * 1. The requested path must resolve inside the uploads root (`resolveStoredPath`).
 * 2. The path must be referenced by an `evidence_attachments` row, so even a bypass of
 *    (1) cannot read an arbitrary file — only files this app deliberately stored.
 * 3. The Content-Type comes from the *stored* sniffed mime, never from the request, and
 *    is sent with `nosniff` plus a `sandbox` CSP so a text/plain artifact cannot be
 *    coerced into executing as HTML.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await context.params;
  // Next has already percent-decoded the segments, so `%2e%2e%2f` arrives as `../`.
  const storedPath = segments.join('/');

  try {
    const row = await db.query.evidenceAttachments.findFirst({
      where: eq(evidenceAttachments.storedPath, storedPath),
    });
    if (!row) {
      return NextResponse.json({ ok: false, error: 'Not found' }, { status: 404 });
    }

    const { buffer } = await readStoredUpload(row.storedPath);
    const inline = INLINE_TYPES.has(row.mimeType);
    const fileName = sanitizeDownloadName(row.originalFileName, 'bin');

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': row.mimeType,
        'Content-Length': String(buffer.byteLength),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${fileName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox; style-src 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin',
        // Content is immutable once written (paths are UUID-based).
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    if (error instanceof UploadRejected) {
      const status = error.code === 'PATH_ESCAPE' ? 400 : 404;
      return NextResponse.json({ ok: false, error: error.message }, { status });
    }
    console.error('[uploads.GET]', error);
    return NextResponse.json({ ok: false, error: 'Read failed' }, { status: 500 });
  }
}
