import { createHash } from 'node:crypto';

export const MAX_UPLOAD_BYTES = 700 * 1024;

export type UploadContentType = 'image/jpeg' | 'image/png' | 'video/mp4' | 'video/webm';

export interface CheckedUpload {
  bytes: Uint8Array;
  contentType: UploadContentType;
  sha256: string;
}

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return signature.every((b, i) => bytes[offset + i] === b);
}

/** Type sniffed from magic bytes; the client-declared type is never trusted on its own. */
export function sniffContentType(bytes: Uint8Array): UploadContentType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) return 'video/mp4';
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  return null;
}

/**
 * Decode and validate an upload: size cap and declared type must equal the sniffed type.
 * Re-encoding, metadata stripping and virus scanning are pending (docs/threat-model/kyc.md).
 */
export function checkUpload(
  dataBase64: string,
  declared: UploadContentType,
  allowed: readonly UploadContentType[],
): CheckedUpload | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
    return null;
  }
  const bytes = new Uint8Array(Buffer.from(dataBase64, 'base64'));
  if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
    return null;
  }
  const sniffed = sniffContentType(bytes);
  if (sniffed === null || sniffed !== declared || !allowed.includes(sniffed)) {
    return null;
  }
  return { bytes, contentType: sniffed, sha256: createHash('sha256').update(bytes).digest('hex') };
}
