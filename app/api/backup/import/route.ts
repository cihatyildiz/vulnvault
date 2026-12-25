import { NextResponse } from 'next/server';
import { readBundle, restoreBundle } from '@/lib/backup/service';
import { summariseBundle } from '@/lib/backup/bundle';

/** A backup of a large engagement is mostly evidence; cap the upload rather than OOM. */
const MAX_BUNDLE_BYTES = 500 * 1024 * 1024;
/** Boundaries and part headers around the file; keep the total within next.config.ts. */
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

/**
 * Restores a bundle, or with `?dryRun=1` reports what it contains without writing.
 *
 * Intake is a Route Handler because the body is multipart. The bundle is treated as
 * untrusted: the JSON is schema-validated and every evidence file is re-sniffed and
 * re-written through `lib/uploads.ts`.
 */
export async function POST(request: Request): Promise<Response> {
  const dryRun = new URL(request.url).searchParams.get('dryRun') === '1';
  const tooLarge = () =>
    NextResponse.json(
      { error: `Backup exceeds the ${Math.floor(MAX_BUNDLE_BYTES / 1024 / 1024)} MB limit.` },
      { status: 413 },
    );

  // Checked before parsing: a body past `proxyClientMaxBodySize` arrives cut short,
  // and would otherwise be reported as unreadable rather than too large.
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (contentLength > MAX_BUNDLE_BYTES + MULTIPART_OVERHEAD_BYTES) return tooLarge();

  let bytes: Uint8Array;
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Attach a backup zip as "file".' }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: 'That file is empty.' }, { status: 400 });
    }
    if (file.size > MAX_BUNDLE_BYTES) return tooLarge();
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return NextResponse.json({ error: 'Could not read the upload.' }, { status: 400 });
  }

  try {
    if (dryRun) {
      const { bundle } = readBundle(bytes);
      return NextResponse.json({ ok: true, dryRun: true, summary: summariseBundle(bundle) });
    }
    const report = await restoreBundle(bytes);
    return NextResponse.json({ ok: true, report });
  } catch (error) {
    // A rejected bundle is expected input, not a server fault; the message is written
    // for the assessor and safe to return.
    const message = error instanceof Error ? error.message : 'Restore failed';
    if (!(error instanceof Error) || error.name !== 'BackupFailed') {
      console.error('[backup:import]', error);
    }
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
