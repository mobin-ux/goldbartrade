import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { resolveDatabaseUrl } from '../db/pool.js';
import { LedgerVerificationService } from '../modules/money-core/ledger/application/ledger-verification.service.js';
import { SettingsService } from '../modules/platform/settings/settings.service.js';

export const LEDGER_VERIFY_QUEUE = 'ledger-verify';
export const JOBS_TIMEZONE = 'Asia/Tehran';

/**
 * Cron / retried jobs on pg-boss (brief §4), in the worker only. pg-boss keeps its own `pgboss`
 * schema in the same database, so a scheduled job survives restarts and runs once across several
 * worker instances. `JOBS_ENABLED=0` turns it off (tests that boot without a database).
 *
 * If pg-boss cannot start (database down), the worker fails to boot and is restarted by its
 * supervisor rather than running without its nightly checks.
 */
@Injectable()
export class WorkerJobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('WorkerJobs');
  private boss: PgBoss | undefined;

  constructor(
    @Inject(LedgerVerificationService) private readonly ledgerChecks: LedgerVerificationService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  get enabled(): boolean {
    return process.env['JOBS_ENABLED'] !== '0';
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) {
      this.logger.log('pg-boss jobs: disabled (JOBS_ENABLED=0)');
      return;
    }
    const boss = new PgBoss({ connectionString: resolveDatabaseUrl(), schema: 'pgboss' });
    boss.on('error', (err: unknown) => this.logger.error(`pg-boss: ${err instanceof Error ? err.message : 'unknown error'}`));
    await boss.start();
    this.boss = boss;

    // W-3: nightly ledger verification (brief §7). The cron is read at start; restart to apply a change.
    const cron = await this.ledgerVerifyCron();
    if ((await boss.getQueue(LEDGER_VERIFY_QUEUE)) === null) await boss.createQueue(LEDGER_VERIFY_QUEUE);
    await boss.schedule(LEDGER_VERIFY_QUEUE, cron, null, { tz: JOBS_TIMEZONE });
    await boss.work(LEDGER_VERIFY_QUEUE, async (jobs) => {
      for (const _job of jobs) {
        await this.ledgerChecks.run('SCHEDULE');
      }
    });
    this.logger.log(`pg-boss jobs: ${LEDGER_VERIFY_QUEUE} scheduled at "${cron}" ${JOBS_TIMEZONE}`);
  }

  async onModuleDestroy(): Promise<void> {
    const boss = this.boss;
    this.boss = undefined;
    if (boss) await boss.stop({ graceful: true, timeout: 30_000 });
  }

  /** The running pg-boss instance (tests send jobs and read schedules through it). */
  get instance(): PgBoss | undefined {
    return this.boss;
  }

  private async ledgerVerifyCron(): Promise<string> {
    const setting = await this.settings.getEffective('jobs.ledger_verify_cron');
    const value = setting?.value;
    if (typeof value !== 'string' || value.trim().split(/\s+/).length !== 5) {
      throw new Error('jobs.ledger_verify_cron must be a 5-field cron string');
    }
    return value.trim();
  }
}
