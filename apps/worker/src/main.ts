import { bootstrapWorker } from '@sharghi/api/worker';
import { pino } from 'pino';

const log = pino({ name: 'worker' });

/**
 * Worker entry point (brief §5): same codebase as the API, no HTTP. Runs the order-expiry
 * sweeper and the other background loops defined in `@sharghi/api/worker`.
 * SIGINT / SIGTERM stop the loops after their in-flight work, then close the database pool.
 */
async function main(): Promise<void> {
  const worker = await bootstrapWorker();
  log.info({ loops: worker.loops }, 'worker started');

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'worker shutting down');
    worker.close().then(
      () => {
        log.info('worker stopped');
        process.exit(0);
      },
      (err: unknown) => {
        log.error({ error: err instanceof Error ? err.message : 'unknown error' }, 'worker shutdown failed');
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err: unknown) => {
  log.fatal({ error: err instanceof Error ? err.message : 'unknown error' }, 'worker failed to start');
  process.exit(1);
});
