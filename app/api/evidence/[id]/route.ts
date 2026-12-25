import { NextResponse } from 'next/server';
import { deleteEvidence } from '@/lib/services/evidence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hard delete: the row and the artifact both go, since evidence holds client data. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    await deleteEvidence(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.name === 'EvidenceNotFound') {
      return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    }
    console.error('[evidence.DELETE]', error);
    return NextResponse.json({ ok: false, error: 'Delete failed' }, { status: 500 });
  }
}
