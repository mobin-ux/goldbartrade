/** Minimal logger surface (Nest's `Logger` satisfies it; tests pass a stub). */
export interface LoopLogger {
  log(message: string): void;
  error(message: string): void;
}

export interface WorkerLoopOptions {
  name: string;
  /** Delay between the end of one tick and the start of the next. `<= 0` disables the loop. */
  periodMs: number;
  tick: () => Promise<void>;
  logger: LoopLogger;
}

/**
 * A dedicated worker loop (brief §4: sub-minute jobs run as loops, cron jobs in pg-boss).
 *
 * Ticks never overlap: the next one is scheduled only after the previous one settles, so a slow
 * database never piles up work. A failing tick is logged and the loop carries on. `stop()` waits
 * for the in-flight tick, so shutdown never cuts a transaction in half.
 */
export class WorkerLoop {
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  private stopped = true;

  constructor(private readonly options: WorkerLoopOptions) {}

  get name(): string {
    return this.options.name;
  }

  get running(): boolean {
    return !this.stopped;
  }

  /** Starts the loop; returns false (and does nothing) when it is disabled by its period. */
  start(): boolean {
    const { periodMs, name, logger } = this.options;
    if (!Number.isSafeInteger(periodMs) || periodMs <= 0) {
      logger.log(`${name}: disabled`);
      return false;
    }
    if (!this.stopped) return true;
    this.stopped = false;
    logger.log(`${name}: started (every ${periodMs} ms)`);
    this.schedule(0);
    return true;
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await this.inFlight;
    this.options.logger.log(`${this.options.name}: stopped`);
  }

  private schedule(delayMs: number): void {
    this.timer = setTimeout(() => void this.run(), delayMs);
  }

  private async run(): Promise<void> {
    if (this.stopped) return;
    this.inFlight = this.options.tick().catch((err: unknown) => {
      this.options.logger.error(`${this.options.name}: tick failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    });
    await this.inFlight;
    this.inFlight = undefined;
    if (!this.stopped) this.schedule(this.options.periodMs);
  }
}

/** Reads a non-negative integer period from the environment (operational knob, not a business setting). */
export function envPeriodMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
}
