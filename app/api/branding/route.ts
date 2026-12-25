import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { listBrandingAssets, storeBrandingAsset } from '@/lib/services/branding';
import { MAX_UPLOAD_BYTES, UploadRejected } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Logo intake. A Route Handler because the body is multipart, like evidence upload. */
export async function POST(request: Request): Promise<Response> {
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Attach an image as "file".' }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'That image is too large.' }, { status: 413 });
    }

    const label = form.get('label');
    const row = await storeBrandingAsset({
      bytes: new Uint8Array(await file.arrayBuffer()),
      fileName: file.name,
      label: typeof label === 'string' ? label : undefined,
    });

    revalidatePath('/report-templates');
    return NextResponse.json({
      ok: true,
      asset: { id: row.id, label: row.label, mimeType: row.mimeType, fileSize: row.fileSize },
    });
  } catch (error) {
    const expected =
      error instanceof UploadRejected ||
      (error instanceof Error && error.name === 'LogoRejected');
    if (!expected) console.error('[branding.POST]', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Upload failed' },
      { status: 400 },
    );
  }
}

export async function GET(): Promise<Response> {
  const assets = await listBrandingAssets();
  return NextResponse.json({
    ok: true,
    assets: assets.map((row) => ({ id: row.id, label: row.label, mimeType: row.mimeType })),
  });
}
