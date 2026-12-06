import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue } from '../../../db/types.js';
import { NOTE_EVENT, customerOutcomeReason, customerStatus } from '../oms/domain/order.state-machine.js';
import { EventBus } from './event-bus.js';

/** Rows are re-read this far behind the cursor: `created_at` is the transaction start, not its commit. */
const OVERLAP_SECONDS = 30;
const SEEN_LIMIT = 10_000;

/**
 * Feeds the in-process `EventBus` from committed rows only, so a rolled-back money transaction
 * never reaches a client: `price.published` outbox events and the append-only `order_events`
 * timeline (every order transition, including claims and hand-overs). Polled every
 * `SSE_RELAY_MS` (default 500 ms, `0` disables; tests call `pollOnce`).
 */
@Injectable()
export class StreamRelay implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('StreamRelay');
  private cursor: Date | null = null;
  private readonly seen = new Set<string>();
  private readonly seenOrder: string[] = [];
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(EventBus) private readonly bus: EventBus,
  ) {}

  async onModuleInit(): Promise<void> {
    this.cursor = await this.dbNow();
    const periodMs = Number(process.env['SSE_RELAY_MS'] ?? '500');
    if (!Number.isSafeInteger(periodMs) || periodMs <= 0) return;
    this.timer = setInterval(() => void this.tick(), periodMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async dbNow(): Promise<Date> {
    const { rows } = await sql<{ now: Date }>`SELECT now() AS now`.execute(this.db);
    return rows[0]!.now;
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.pollOnce();
    } catch (err) {
      this.logger.warn(`stream relay poll failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      this.running = false;
    }
  }

  private markSeen(id: string): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    this.seenOrder.push(id);
    if (this.seenOrder.length > SEEN_LIMIT) this.seen.delete(this.seenOrder.shift()!);
    return true;
  }

  /** Publishes every newly committed row once; returns how many events were published. */
  async pollOnce(): Promise<number> {
    const cursor = this.cursor ?? (await this.dbNow());
    const since = sql<Date>`${cursor}::timestamptz - make_interval(secs => ${OVERLAP_SECONDS})`;
    const [prices, transitions] = await Promise.all([
      this.db
        .selectFrom('outbox_events')
        .select(['id', 'payload_json', 'created_at'])
        .where('type', '=', 'price.published')
        .where('created_at', '>=', since)
        .orderBy('created_at')
        .orderBy('id')
        .execute(),
      this.db
        .selectFrom('order_events as e')
        .innerJoin('orders as o', 'o.id', 'e.order_id')
        .select(['e.id', 'e.kind', 'e.created_at', 'o.id as order_id', 'o.customer_id', 'o.state', 'o.reject_reason_code'])
        .where('e.created_at', '>=', since)
        .orderBy('e.created_at')
        .orderBy('e.id')
        .execute(),
    ]);
    let published = 0;
    let newest = cursor;
    for (const p of prices) {
      if (p.created_at > newest) newest = p.created_at;
      if (!this.markSeen(p.id)) continue;
      this.bus.publish('price', { kind: 'all' }, p.payload_json);
      published += 1;
    }
    const touched = new Map<string, (typeof transitions)[number]>();
    for (const e of transitions) {
      if (e.created_at > newest) newest = e.created_at;
      if (!this.markSeen(e.id)) continue;
      // an internal note refreshes staff screens only; the customer's status did not change
      if (e.kind !== NOTE_EVENT) touched.set(e.order_id, e);
      this.bus.publish('desk', { kind: 'staff' }, { orderId: e.order_id, event: e.kind });
      published += 1;
    }
    // one customer event per order per poll, with the current customer-safe status
    for (const e of touched.values()) {
      const data: JsonValue = {
        orderId: e.order_id,
        status: customerStatus(e.state),
        outcomeReason: customerOutcomeReason(e.state, e.reject_reason_code),
      };
      this.bus.publish('order', { kind: 'customer', customerId: e.customer_id }, data);
      published += 1;
    }
    this.cursor = newest;
    return published;
  }
}
