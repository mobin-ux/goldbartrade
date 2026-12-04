import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalDiskObjectStorage, objectStorageDir } from './local-disk-storage.js';
import { isSafeObjectKey } from './ports.js';

describe('local disk object storage (P5-32)', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'sg-objects-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes, reads back and replaces a file; a missing key is null', async () => {
    const a = new LocalDiskObjectStorage(root);
    const b = new LocalDiskObjectStorage(root); // a second process on the same folder
    await a.putObject('reports/DAILY_TRADES/x.csv', new TextEncoder().encode('one'), 'text/csv');
    expect(new TextDecoder().decode((await b.getObject('reports/DAILY_TRADES/x.csv'))!)).toBe('one');
    await a.putObject('reports/DAILY_TRADES/x.csv', new TextEncoder().encode('two'), 'text/csv');
    expect(new TextDecoder().decode((await b.getObject('reports/DAILY_TRADES/x.csv'))!)).toBe('two');
    expect(await b.getObject('reports/none.csv')).toBeNull();
    // no temporary file is left behind
    expect(await readdir(join(root, 'reports', 'DAILY_TRADES'))).toEqual(['x.csv']);
  });

  it('refuses keys that could leave the folder', async () => {
    const s = new LocalDiskObjectStorage(root);
    for (const key of ['../x', 'a/../../x', '/etc/passwd', 'a\\b', 'a//b', './a', '', 'a/./b']) {
      expect(isSafeObjectKey(key), key).toBe(false);
      await expect(s.getObject(key)).rejects.toThrow('Invalid object key');
    }
    expect(isSafeObjectKey('kyc/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001/selfie_video/ab12')).toBe(true);
  });

  it('needs an absolute folder, chosen by OBJECT_STORAGE_DIR', () => {
    expect(() => new LocalDiskObjectStorage('relative/dir')).toThrow('absolute');
    expect(objectStorageDir({})).toBeNull();
    expect(objectStorageDir({ OBJECT_STORAGE_DIR: '  ' })).toBeNull();
    expect(objectStorageDir({ OBJECT_STORAGE_DIR: '/var/lib/x' })).toBe('/var/lib/x');
  });
});
