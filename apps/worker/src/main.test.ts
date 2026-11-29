import { describe, expect, it } from 'vitest';

// Behaviour is tested in apps/api (src/worker/worker.boot.test.ts); this only proves the package
// export resolves. Loading the whole compiled API graph cold takes several seconds.
describe('worker', () => {
  it('resolves the worker entry exported by @sharghi/api', async () => {
    const mod = await import('@sharghi/api/worker');
    expect(typeof mod.bootstrapWorker).toBe('function');
  }, 60_000);
});
