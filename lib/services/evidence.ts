import { unlink } from 'node:fs/promises';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db as defaultDb, type Database } from '@/db/client';
import { evidenceAttachments, findings, type EvidenceAttachment } from '@/db/schema';
import { writeAudit } from '@/lib/audit';
import { resolveStoredPath, storeUpload } from '@/lib/uploads';
import { uuidField } from '@/lib/validation/common';

/*
 * Evidence attachments. Bytes are written before the row, so a failed sniff or decode
 * never leaves a database row pointing at nothing; a failed insert unlinks the file, so a
 * client screenshot is never orphaned on disk. Deleting evidence is a hard delete of both.
 */

export const attachEvidenceSchema = z
  .object({
    findingId: uuidField.optional(),
    assessmentId: uuidField.optional(),
    caption: z.string().trim().max(500).optional(),
    isRetestEvidence: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.findingId) !== Boolean(v.assessmentId), {
    message: 'Provide exactly one of findingId or assessmentId',
  });

export type AttachEvidenceInput = z.input<typeof attachEvidenceSchema>;

/**
 * Validates and stores the bytes, then records the row. The write to disk happens first
 * so a failed sniff/decode never leaves an orphan database row pointing at nothing.
 */
export async function attachEvidence(
  input: AttachEvidenceInput,
  file: { bytes: Uint8Array; fileName: string },
  db: Database = defaultDb,
): Promise<EvidenceAttachment> {
  const data = attachEvidenceSchema.parse(input);

  if (data.findingId) {
    const parent = await db.query.findings.findFirst({
      where: and(eq(findings.id, data.findingId), isNull(findings.deletedAt)),
      columns: { id: true },
    });
    if (!parent) throw new EvidenceOwnerMissing(data.findingId);
  }

  const stored = await storeUpload(file.bytes, file.fileName);

  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(evidenceAttachments)
        .values({
          findingId: data.findingId ?? null,
          assessmentId: data.assessmentId ?? null,
          originalFileName: stored.originalFileName,
          storedPath: stored.storedPath,
          mimeType: stored.mimeType,
          fileSize: stored.fileSize,
          sha256: stored.sha256,
          caption: data.caption ?? null,
          isRetestEvidence: data.isRetestEvidence,
        })
        .returning();
      if (!row) throw new Error('Insert returned no evidence row');

      await writeAudit(tx, [
        {
          entityType: 'evidence',
          entityId: row.id,
          action: 'CREATE',
          newValue: { fileName: row.originalFileName, sha256: row.sha256 },
        },
      ]);
      return row;
    });
  } catch (error) {
    // Roll the file back so a failed insert cannot leave an unreferenced artifact on
    // disk containing client data.
    await unlink(stored.absolutePath).catch(() => undefined);
    throw error;
  }
}

export async function listEvidenceForFinding(
  findingId: string,
  db: Database = defaultDb,
): Promise<EvidenceAttachment[]> {
  return db
    .select()
    .from(evidenceAttachments)
    .where(eq(evidenceAttachments.findingId, findingId))
    .orderBy(asc(evidenceAttachments.sortOrder), asc(evidenceAttachments.createdAt));
}

export async function getEvidence(
  id: string,
  db: Database = defaultDb,
): Promise<EvidenceAttachment | null> {
  const row = await db.query.evidenceAttachments.findFirst({
    where: eq(evidenceAttachments.id, id),
  });
  return row ?? null;
}

/** Hard delete: the row and the artifact both go, since evidence holds client data. */
export async function deleteEvidence(id: string, db: Database = defaultDb): Promise<void> {
  const row = await getEvidence(id, db);
  if (!row) throw new EvidenceNotFound(id);

  await db.transaction(async (tx) => {
    await tx.delete(evidenceAttachments).where(eq(evidenceAttachments.id, id));
    await writeAudit(tx, [{ entityType: 'evidence', entityId: id, action: 'DELETE' }]);
  });

  await unlink(resolveStoredPath(row.storedPath)).catch(() => undefined);
}

export class EvidenceNotFound extends Error {
  constructor(readonly id: string) {
    super(`Evidence ${id} not found`);
    this.name = 'EvidenceNotFound';
  }
}

export class EvidenceOwnerMissing extends Error {
  constructor(readonly id: string) {
    super(`Evidence owner ${id} not found`);
    this.name = 'EvidenceOwnerMissing';
  }
}
