import { pino } from 'pino';

const log = pino({ name: 'worker' });

/**
 * Worker entry point (same deployable family as the API).
 * Phase 0: boots and idles. pg-boss / outbox / expiry sweeper arrive in Phase 1+.
 */
async function main(): Promise<void> {
  log.info({ status: 'ok', service: 'worker' }, 'worker started (idle stub)');

  const shutdown = (): void => {
    log.info('worker shutting down');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // Keep process alive in production; in tests the process exits after import.
  if (process.env['WORKER_IDLE'] !== '0') {
    await new Promise(() => {
      /* park */
    });
  }
}

void main();
