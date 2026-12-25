import { NextResponse } from 'next/server';
import { attachEvidence } from '@/lib/services/evidence';
import { MAX_UPLOAD_BYTES } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Evidence intake. Validation lives in lib/uploads.ts — the client's Content-Type and
 * filename are treated as untrusted display data, and the real type is sniffed from
 * magic bytes.
 */
export async function POST(request: Request) {
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (contentLength > MAX_UPLOAD_BYTES * 1.1) {
    return NextResponse.json({ ok: false, error: 'Payload too large' }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: 'Expected multipart/form-data' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: 'Missing file field' }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ ok: false, error: 'File exceeds the size limit' }, { status: 413 });
  }

  const findingId = asOptionalString(form.get('findingId'));
  const assessmentId = asOptionalString(form.get('assessmentId'));
  const caption = asOptionalString(form.get('caption'));

  try {
    const row = await attachEvidence(
      {
        findingId,
        assessmentId,
        caption,
        isRetestEvidence: form.get('isRetestEvidence') === 'true',
      },
      { bytes: new Uint8Array(await file.arrayBuffer()), fileName: file.name },
    );
    return NextResponse.json({ ok: true, data: row }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.name === 'UploadRejected') {
      return NextResponse.json({ ok: false, error: error.message }, { status: 415 });
    }
    if (error instanceof Error && error.name === 'EvidenceOwnerMissing') {
      return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.name === 'ZodError') {
      return NextResponse.json({ ok: false, error: 'Invalid request' }, { status: 400 });
    }
    console.error('[uploads.POST]', error);
    return NextResponse.json({ ok: false, error: 'Upload failed' }, { status: 500 });
  }
}

function asOptionalString(value: FormDataEntryValue | null): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
