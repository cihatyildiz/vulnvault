import { unlink } from 'node:fs/promises';
import { desc, eq } from 'drizzle-orm';
import { db as defaultDb, type Database } from '@/db/client';
import { brandingAssets, type BrandingAsset } from '@/db/schema';
import { UserFacingError } from '@/lib/errors';
import { resolveStoredPath, storeUpload } from '@/lib/uploads';

/**
 * Report cover logos. Ingest goes through `storeUpload`, so the type is sniffed from the
 * magic bytes, image metadata is stripped by re-encoding and the path is server-generated
 * — the same pipeline evidence uses.
 */

/** A logo has to render as a picture in HTML, PDF and DOCX; PDF and text files cannot. */
const LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function storeBrandingAsset(
  input: { bytes: Uint8Array; fileName: string; label?: string },
  db: Database = defaultDb,
): Promise<BrandingAsset> {
  const stored = await storeUpload(input.bytes, input.fileName);

  if (!LOGO_TYPES.has(stored.mimeType)) {
    // Roll the file back: nothing else references it yet.
    await unlink(stored.absolutePath).catch(() => undefined);
    throw new LogoRejected(
      `A logo must be a PNG, JPEG or WebP image; that file is ${stored.mimeType}.`,
    );
  }

  const [row] = await db
    .insert(brandingAssets)
    .values({
      label: input.label?.trim() || stored.originalFileName,
      originalFileName: stored.originalFileName,
      storedPath: stored.storedPath,
      mimeType: stored.mimeType,
      fileSize: stored.fileSize,
      sha256: stored.sha256,
    })
    .returning();
  if (!row) {
    await unlink(stored.absolutePath).catch(() => undefined);
    throw new Error('Insert returned no branding asset row');
  }
  return row;
}

export async function listBrandingAssets(db: Database = defaultDb): Promise<BrandingAsset[]> {
  return db.select().from(brandingAssets).orderBy(desc(brandingAssets.createdAt));
}

export async function getBrandingAsset(
  id: string,
  db: Database = defaultDb,
): Promise<BrandingAsset | null> {
  const row = await db.query.brandingAssets.findFirst({ where: eq(brandingAssets.id, id) });
  return row ?? null;
}

/**
 * Hard delete, like evidence: an unreferenced image on disk is a liability rather than a
 * convenience. Reports that snapshotted this logo simply stop showing one — their
 * `headerFooterConfig` keeps the id, so the omission is visible rather than silent.
 */
export async function deleteBrandingAsset(id: string, db: Database = defaultDb): Promise<void> {
  const row = await getBrandingAsset(id, db);
  if (!row) throw new LogoNotFound(id);
  await db.delete(brandingAssets).where(eq(brandingAssets.id, id));
  await unlink(resolveStoredPath(row.storedPath)).catch(() => undefined);
}

export class LogoRejected extends UserFacingError {
  constructor(message: string) {
    super(message);
    this.name = 'LogoRejected';
  }
}

export class LogoNotFound extends UserFacingError {
  constructor(readonly id: string) {
    super('That logo no longer exists.');
    this.name = 'LogoNotFound';
  }
}
