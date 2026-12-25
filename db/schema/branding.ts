import { char, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { timestamps } from './shared';

/**
 * Logos for report covers.
 *
 * A separate table rather than a path string in `headerFooterConfig`, because
 * `/api/uploads/[...path]` deliberately serves only paths recorded in
 * `evidence_attachments` — a bare path in a JSON column would either be unservable or
 * force that check to be relaxed. Evidence is not a fit either: its check constraint
 * requires exactly one owner (a finding or a project), and a logo belongs to neither.
 *
 * Install-wide, not per project: the logo is the assessor's own branding, so it survives
 * a project purge and is not part of a per-project backup.
 */
export const brandingAssets = pgTable(
  'branding_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    label: text('label').notNull(),
    /** Display only. Never used to construct a filesystem path (see lib/uploads.ts). */
    originalFileName: text('original_file_name').notNull(),
    /** Server-generated, relative to UPLOADS_DIR. */
    storedPath: text('stored_path').notNull(),
    /** Sniffed from magic bytes at ingest, not taken from the client. */
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    ...timestamps,
  },
  (t) => [index('branding_assets_created_idx').on(t.createdAt.desc())],
);

export type BrandingAsset = typeof brandingAssets.$inferSelect;
