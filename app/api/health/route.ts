import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/db/client';

export const dynamic = 'force-dynamic';

/** Readiness probe. The e2e suite and `npm run verify` wait on this before driving the UI. */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({ ok: true, database: 'up' });
  } catch (error) {
    console.error('[health]', error);
    return NextResponse.json({ ok: false, database: 'down' }, { status: 503 });
  }
}
