import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { getEnv } from '@/lib/env';
import { UserFacingError } from '@/lib/errors';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/**
 * Allowlist keyed by the mime sniffed from magic bytes — never the client's
 * Content-Type or file extension. SVG is absent on purpose: it is a script container,
 * and serving one inline would be stored XSS in the evidence viewer.
 */
export const ALLOWED_UPLOAD_TYPES = {
  'image/png': { ext: 'png', raster: true },
  'image/jpeg': { ext: 'jpg', raster: true },
  'image/webp': { ext: 'webp', raster: true },
  'application/pdf': { ext: 'pdf', raster: false },
  'text/plain': { ext: 'txt', raster: false },
} as const;

export type AllowedMimeType = keyof typeof ALLOWED_UPLOAD_TYPES;

export function isAllowedMimeType(value: string): value is AllowedMimeType {
  return Object.hasOwn(ALLOWED_UPLOAD_TYPES, value);
}

export class UploadRejected extends UserFacingError {
  constructor(
    message: string,
    readonly code:
      | 'TOO_LARGE'
      | 'EMPTY'
      | 'UNSUPPORTED_TYPE'
      | 'PATH_ESCAPE'
      | 'NOT_FOUND'
      | 'IMAGE_UNREADABLE',
  ) {
    super(message);
    this.name = 'UploadRejected';
  }
}

/** Absolute uploads root. Every filesystem path in the app is resolved against this. */
export function uploadsRoot(): string {
  return path.resolve(process.cwd(), getEnv().UPLOADS_DIR);
}

/**
 * The only place a stored path is turned into a filesystem path.
 *
 * Rejects anything that resolves outside the uploads root — `../`, encoded traversal
 * that the router already decoded, absolute paths, and symlink-style prefix tricks such
 * as `/data/uploads-evil` that share a string prefix with the root.
 *
 * @throws UploadRejected When the path escapes the root.
 */
export function resolveStoredPath(storedPath: string): string {
  if (storedPath.includes('\0')) {
    throw new UploadRejected('Null byte in path', 'PATH_ESCAPE');
  }
  const root = uploadsRoot();
  const resolved = path.resolve(root, storedPath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new UploadRejected('Resolved path escapes the uploads root', 'PATH_ESCAPE');
  }
  return resolved;
}

/** Filename safe to echo back in a Content-Disposition header. */
export function sanitizeDownloadName(originalFileName: string, fallbackExt: string): string {
  const base = path
    .basename(originalFileName)
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  if (!base) return `evidence.${fallbackExt}`;
  return base.includes('.') ? base : `${base}.${fallbackExt}`;
}

export interface StoredUpload {
  storedPath: string;
  absolutePath: string;
  mimeType: AllowedMimeType;
  fileSize: number;
  sha256: string;
  originalFileName: string;
}

/**
 * Validates, normalizes and writes an uploaded artifact.
 *
 * Raster images are re-encoded through sharp, which drops every metadata block —
 * client-office GPS coordinates in a screenshot embedded in a deliverable is a real
 * incident, not a hypothetical. `.rotate()` bakes in EXIF orientation first so the
 * stripped image is not displayed sideways.
 */
export async function storeUpload(
  input: Uint8Array,
  originalFileName: string,
): Promise<StoredUpload> {
  if (input.byteLength === 0) {
    throw new UploadRejected('Empty file', 'EMPTY');
  }
  if (input.byteLength > MAX_UPLOAD_BYTES) {
    throw new UploadRejected(
      `File exceeds the ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)} MB limit`,
      'TOO_LARGE',
    );
  }

  const buffer = Buffer.from(input);
  const sniffed = await fileTypeFromBuffer(buffer);
  // file-type cannot identify plain text (it has no magic bytes), so text/plain is
  // accepted only when the payload is valid UTF-8 without control characters.
  const mimeType: string = sniffed?.mime ?? (looksLikePlainText(buffer) ? 'text/plain' : '');

  if (!isAllowedMimeType(mimeType)) {
    throw new UploadRejected(
      `Unsupported file type${sniffed ? ` (${sniffed.mime})` : ''}. Allowed: ${Object.keys(
        ALLOWED_UPLOAD_TYPES,
      ).join(', ')}`,
      'UNSUPPORTED_TYPE',
    );
  }

  const spec = ALLOWED_UPLOAD_TYPES[mimeType];
  let payload: Buffer = buffer;

  if (spec.raster) {
    try {
      payload = await stripImageMetadata(buffer, mimeType);
    } catch {
      // A file whose magic bytes claim PNG but which sharp cannot decode is malformed
      // or a polyglot; refuse it rather than storing something undecodable.
      throw new UploadRejected('Image could not be decoded', 'IMAGE_UNREADABLE');
    }
  }

  const now = new Date();
  const relativeDir = path.join(
    String(now.getUTCFullYear()),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
  );
  const storedPath = path.join(relativeDir, `${randomUUID()}.${spec.ext}`);
  const absolutePath = resolveStoredPath(storedPath);

  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, payload, { mode: 0o600 });

  return {
    storedPath,
    absolutePath,
    mimeType,
    fileSize: payload.byteLength,
    sha256: createHash('sha256').update(payload).digest('hex'),
    originalFileName: originalFileName.slice(0, 255) || `evidence.${spec.ext}`,
  };
}

async function stripImageMetadata(buffer: Buffer, mimeType: AllowedMimeType): Promise<Buffer> {
  // sharp omits metadata unless withMetadata() is called, so re-encoding is the strip.
  const pipeline = sharp(buffer, { limitInputPixels: 40_000_000 }).rotate();
  switch (mimeType) {
    case 'image/png':
      return pipeline.png({ compressionLevel: 9 }).toBuffer();
    case 'image/jpeg':
      return pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    case 'image/webp':
      return pipeline.webp({ quality: 90 }).toBuffer();
    default:
      return buffer;
  }
}

/**
 * Markup that must never be accepted through the plain-text path.
 *
 * `file-type` identifies by magic bytes and so cannot recognise SVG, HTML or XHTML —
 * they are text. Without this guard an `.svg` upload is classified `text/plain` and
 * stored, which puts a script container inside the evidence store and leaves the
 * application one relaxed `Content-Disposition` away from stored XSS.
 */
function looksLikeMarkup(text: string): boolean {
  const head = text.replace(/^﻿/, '').trimStart().slice(0, 1024).toLowerCase();
  if (head.startsWith('<')) return true;
  return /<svg[\s>]|<!doctype\s+html|<html[\s>]|<script[\s>]|<\?xml/.test(head);
}

function looksLikePlainText(buffer: Buffer): boolean {
  if (buffer.byteLength > 2 * 1024 * 1024) return false;
  const text = buffer.toString('utf8');
  if (text.includes('�')) return false;
  if (looksLikeMarkup(text)) return false;
  // Allow tab, LF, CR; reject other C0 controls that indicate a binary payload.
  return !/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(text);
}

export async function readStoredUpload(
  storedPath: string,
): Promise<{ buffer: Buffer; size: number }> {
  const absolutePath = resolveStoredPath(storedPath);
  try {
    const info = await stat(absolutePath);
    if (!info.isFile()) throw new UploadRejected('Not a file', 'NOT_FOUND');
    return { buffer: await readFile(absolutePath), size: info.size };
  } catch (error) {
    if (error instanceof UploadRejected) throw error;
    throw new UploadRejected('Stored artifact is missing', 'NOT_FOUND');
  }
}
