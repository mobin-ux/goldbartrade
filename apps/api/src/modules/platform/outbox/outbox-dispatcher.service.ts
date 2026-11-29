import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { withTransaction, type Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import { SettingsService } from '../settings/settings.service.js';
import { OutboxConsumerRegistry, type OutboxEvent } from './outbox-consumer.registry.js';

export interface DispatchResult {
  published: number;
  failed: number;
  parked: number;
}

/** Longest retry delay (W-5): backoff is 2^attempts seconds, capped here. */
const MAX_BACKOFF_SECONDS = 300;
const MAX_ERROR_LENGTH = 300;

/**
 * Transactional-outbox dispatcher (brief §6.2), run by the worker.
 *
 * Each event is handled in its own transaction: claim it (`FOR UPDATE SKIP LOCKED`, so several
 * dispatchers never take the same row), run its consumers with that transaction, set
 * `published_at`, commit. A consumer failure rolls all of that back; the event is then retried
 * with exponential backoff and, after `outbox.max_attempts`, parked: it stays unpublished and is no
 * longer claimed, for staff follow-up (W-5). Events with no consumer are simply marked published.
 */
@Injectable()
export class OutboxDispatcher {
  private readonly logger = new Logger('OutboxDispatcher');

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OutboxConsumerRegistry) private readonly registry: OutboxConsumerRegistry,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /** Dispatches due events until none is left or `limit` were handled. */
  async dispatchOnce(limit = 100): Promise<DispatchResult> {
    const maxAttempts = await this.settings.getInt('outbox.max_attempts');
    const result: DispatchResult = { published: 0, failed: 0, parked: 0 };
    for (let handled = 0; handled < limit; handled += 1) {
      let claimed: OutboxEvent | undefined;
      try {
        const done = await withTransaction(this.db, async (trx) => {
          claimed = undefined;
          const event = await this.claim(trx, maxAttempts);
          if (!event) return false;
          claimed = event;
          for (const consumer of this.registry.consumersFor(event.type)) {
            await consumer.handle(trx, event);
          }
          await trx.updateTable('outbox_events').set({ published_at: sql<Date>`now()` }).where('id', '=', event.id).execute();
          return true;
        });
        if (!done) break;
        result.published += 1;
      } catch (err) {
        if (!claimed) throw err; // the claim itself failed: let the loop log it and retry later
        const parked = await this.recordFailure(claimed, err, maxAttempts);
        if (parked) result.parked += 1;
        else result.failed += 1;
      }
    }
    return result;
  }

  private async claim(trx: Db, maxAttempts: number): Promise<OutboxEvent | undefined> {
    const row = await trx
      .selectFrom('outbox_events')
      .select(['id', 'type', 'aggregate_type', 'aggregate_id', 'payload_json', 'attempts', 'created_at'])
      .where('published_at', 'is', null)
      .where('available_at', '<=', sql<Date>`now()`)
      .where('attempts', '<', maxAttempts)
      .orderBy('available_at')
      .orderBy('id')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();
    return (
      row && {
        id: row.id,
        type: row.type,
        aggregateType: row.aggregate_type,
        aggregateId: row.aggregate_id,
        payload: row.payload_json,
        attempts: row.attempts,
        createdAt: row.created_at,
      }
    );
  }

  /** Returns true when this failure parked the event. Only the message is kept (no payload, no PII). */
  private async recordFailure(event: OutboxEvent, err: unknown, maxAttempts: number): Promise<boolean> {
    const message = (err instanceof Error ? err.message : 'unknown error').slice(0, MAX_ERROR_LENGTH);
    const row = await this.db
      .updateTable('outbox_events')
      .set({
        attempts: sql<number>`attempts + 1`,
        last_error: message,
        available_at: sql<Date>`now() + make_interval(secs => least(power(2, attempts + 1), ${MAX_BACKOFF_SECONDS}))`,
      })
      .where('id', '=', event.id)
      .where('published_at', 'is', null) // another dispatcher may have succeeded meanwhile
      .returning('attempts')
      .executeTakeFirst();
    if (!row) return false;
    if (row.attempts >= maxAttempts) {
      this.logger.error(`outbox event ${event.id} (${event.type}) parked after ${row.attempts} attempts: ${message}`);
      return true;
    }
    this.logger.warn(`outbox event ${event.id} (${event.type}) failed (attempt ${row.attempts}): ${message}`);
    return false;
  }
}
