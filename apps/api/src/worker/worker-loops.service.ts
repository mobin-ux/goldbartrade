import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { BroadcastService } from '../modules/control/broadcast/application/broadcast.service.js';
import { PriceFeedPoller } from '../modules/money-core/pricing/application/price-feed-poller.service.js';
import { OutboxDispatcher } from '../modules/platform/outbox/outbox-dispatcher.service.js';
import { OrderExpiryService } from '../modules/trading/desk/application/order-expiry.service.js';
import { envPeriodMs, WorkerLoop } from './worker-loop.js';

/**
 * Owns the worker's dedicated loops. They start after every module is initialised and stop in
 * `onModuleDestroy`, which Nest runs before `onApplicationShutdown` closes the database pool, so
 * an in-flight transaction always finishes first.
 */
@Injectable()
export class WorkerLoopsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Worker');
  private readonly loops: WorkerLoop[];

  constructor(
    @Inject(OrderExpiryService) expiry: OrderExpiryService,
    @Inject(OutboxDispatcher) outbox: OutboxDispatcher,
    @Inject(PriceFeedPoller) prices: PriceFeedPoller,
    @Inject(BroadcastService) broadcasts: BroadcastService,
  ) {
    this.loops = [
      // Review-deadline sweeper (brief §9): one-second loop, FOR UPDATE SKIP LOCKED per order.
      new WorkerLoop({
        name: 'order-expiry',
        periodMs: envPeriodMs('ORDER_EXPIRY_SWEEP_MS', 1000),
        logger: this.logger,
        tick: async () => {
          const result = await expiry.sweepOnce();
          if (result.failed > 0) this.logger.warn(`order-expiry: ${result.failed} order(s) failed and will be retried`);
        },
      }),
      // Transactional outbox (brief §6.2): each event in its own transaction, at-least-once.
      new WorkerLoop({
        name: 'outbox-dispatch',
        periodMs: envPeriodMs('OUTBOX_DISPATCH_MS', 500),
        logger: this.logger,
        tick: async () => {
          await outbox.dispatchOnce();
        },
      }),
      // Price feed (brief §8). Checks every second; pricing.feed_poll_seconds decides what is due (0 = off, W-4).
      new WorkerLoop({
        name: 'price-feed',
        periodMs: envPeriodMs('PRICE_POLL_TICK_MS', 1000),
        logger: this.logger,
        tick: async () => {
          await prices.pollIfDue();
        },
      }),
      // Scheduled broadcasts (Phase 6 slice d): each due message in its own transaction, SKIP LOCKED.
      new WorkerLoop({
        name: 'broadcast-schedule',
        periodMs: envPeriodMs('BROADCAST_SCHEDULE_MS', 10_000),
        logger: this.logger,
        tick: async () => {
          const result = await broadcasts.sendDue();
          if (result.failed > 0) this.logger.warn(`broadcast-schedule: ${result.failed} message(s) failed and will be retried`);
        },
      }),
    ];
  }

  onApplicationBootstrap(): void {
    for (const loop of this.loops) loop.start();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.loops.map((l) => l.stop()));
  }

  /** Names of the loops currently running (for the boot log and tests). */
  runningLoops(): string[] {
    return this.loops.filter((l) => l.running).map((l) => l.name);
  }
}
