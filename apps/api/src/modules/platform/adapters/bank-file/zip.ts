import { inflateRawSync } from 'node:zlib';

/** Upper bound for one unpacked entry: a statement sheet is far smaller, a zip bomb is not. */
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

/**
 * The entries of a zip archive (the container of .xlsx), unpacked on demand. Only what Excel writes
 * is supported: stored and deflated entries, no encryption, no zip64.
 */
export function openZip(bytes: Uint8Array): (name: string) => string | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const entries = new Map<string, { method: number; packed: number; offset: number }>();
  for (let i = 0; i < count; i += 1) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
    const nameLength = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength).replace(/\\/g, '/').replace(/^\//, '');
    if ((buf.readUInt16LE(at + 8) & 1) !== 0) throw new Error('encrypted zip entry');
    entries.set(name.toLowerCase(), { method: buf.readUInt16LE(at + 10), packed: buf.readUInt32LE(at + 20), offset: buf.readUInt32LE(at + 42) });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return (name) => {
    const e = entries.get(name.toLowerCase());
    if (!e) return null;
    if (buf.readUInt32LE(e.offset) !== 0x04034b50) throw new Error('damaged zip entry');
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const packed = buf.subarray(start, start + e.packed);
    if (e.method === 0) return packed.toString('utf8');
    if (e.method !== 8) throw new Error('unsupported zip compression');
    return inflateRawSync(packed, { maxOutputLength: MAX_ENTRY_BYTES }).toString('utf8');
  };
}
