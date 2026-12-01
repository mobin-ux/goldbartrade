import { afterEach, describe, expect, it, vi } from 'vitest';
import { envPeriodMs, WorkerLoop, type LoopLogger } from './worker-loop.js';

function logger(): LoopLogger & { lines: string[] } {
  const lines: string[] = [];
  return { lines, log: (m) => lines.push(`log ${m}`), error: (m) => lines.push(`error ${m}`) };
}

describe('WorkerLoop', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete process.env['TEST_LOOP_MS'];
  });

  it('is disabled by a zero or invalid period', () => {
    for (const periodMs of [0, -5, Number.NaN, 1.5]) {
      const loop = new WorkerLoop({ name: 'x', periodMs, tick: async () => undefined, logger: logger() });
      expect(loop.start()).toBe(false);
      expect(loop.running).toBe(false);
    }
  });

  it('never overlaps ticks and waits for the in-flight tick on stop', async () => {
    vi.useFakeTimers();
    let active = 0;
    let maxActive = 0;
    let runs = 0;
    let release: () => void = () => undefined;
    const tick = async (): Promise<void> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      runs += 1;
      await new Promise<void>((r) => (release = r));
      active -= 1;
    };
    const loop = new WorkerLoop({ name: 'x', periodMs: 10, tick, logger: logger() });
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(runs).toBe(1);
    await vi.advanceTimersByTimeAsync(100); // tick still running: no second tick may start
    expect(runs).toBe(1);

    let stopped = false;
    const stopping = loop.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false); // waits for the in-flight tick
    release();
    await stopping;
    expect(stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(runs).toBe(1); // nothing scheduled after stop
    expect(maxActive).toBe(1);
  });

  it('logs a failing tick and keeps going', async () => {
    vi.useFakeTimers();
    const log = logger();
    let runs = 0;
    const loop = new WorkerLoop({
      name: 'boom',
      periodMs: 5,
      tick: async () => {
        runs += 1;
        if (runs === 1) throw new Error('db down');
      },
      logger: log,
    });
    loop.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5);
    await loop.stop();
    expect(runs).toBeGreaterThanOrEqual(2);
    expect(log.lines).toContain('error boom: tick failed: db down');
  });

  it('reads env periods with a fallback', () => {
    expect(envPeriodMs('TEST_LOOP_MS', 1000)).toBe(1000);
    process.env['TEST_LOOP_MS'] = '0';
    expect(envPeriodMs('TEST_LOOP_MS', 1000)).toBe(0);
    process.env['TEST_LOOP_MS'] = 'abc';
    expect(envPeriodMs('TEST_LOOP_MS', 1000)).toBe(1000);
  });
});
