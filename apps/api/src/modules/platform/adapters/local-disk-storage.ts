import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { isSafeObjectKey, type ObjectStoragePort } from './ports.js';

/**
 * Object storage in a local folder (P5-32), shared by the API and the worker on one host, for
 * development and staging until a hosted store is connected. `OBJECT_STORAGE_DIR` selects it;
 * without it each process keeps files in memory (the fake). Files are written to a temporary name
 * and renamed, so a reader never sees half a file. Keys are checked so none can leave the folder.
 */
export class LocalDiskObjectStorage implements ObjectStoragePort {
  private readonly root: string;

  constructor(root: string) {
    if (!isAbsolute(root)) throw new Error('OBJECT_STORAGE_DIR must be an absolute path');
    this.root = resolve(root);
  }

  async putObject(key: string, bytes: Uint8Array, _contentType: string): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o750 });
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, bytes, { mode: 0o640, flag: 'wx' });
      await rename(temp, path);
    } catch (err) {
      await rm(temp, { force: true });
      throw err;
    }
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.path(key)));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  private path(key: string): string {
    if (!isSafeObjectKey(key)) throw new Error('Invalid object key');
    const path = resolve(join(this.root, key));
    if (!path.startsWith(this.root + sep)) throw new Error('Invalid object key');
    return path;
  }
}

/** The folder from `OBJECT_STORAGE_DIR`, or null to keep files in memory. */
export function objectStorageDir(env: NodeJS.ProcessEnv): string | null {
  const dir = env['OBJECT_STORAGE_DIR']?.trim();
  return dir ? dir : null;
}
