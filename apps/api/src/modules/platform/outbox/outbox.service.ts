import { Inject, Injectable } from '@nestjs/common';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue } from '../../../db/types.js';

export interface OutboxEventInput {
  type: string;
  aggregateType?: string | undefined;
  aggregateId?: string | undefined;
  payload: JsonValue;
  /** Delay dispatch until this time (defaults to now, DB clock). */
  availableAt?: Date | undefined;
}

/**
 * Transactional outbox: events are inserted in the SAME transaction as the state change and
 * dispatched at-least-once by the worker (Phase 1 step 8). Nothing external is called here.
 */
@Injectable()
export class OutboxService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async enqueue(event: OutboxEventInput, trx?: Db): Promise<string> {
    const row = await (trx ?? this.db)
      .insertInto('outbox_events')
      .values({
        type: event.type,
        aggregate_type: event.aggregateType ?? null,
        aggregate_id: event.aggregateId ?? null,
        payload_json: JSON.stringify(event.payload),
        ...(event.availableAt ? { available_at: event.availableAt } : {}),
        last_error: null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }
}
