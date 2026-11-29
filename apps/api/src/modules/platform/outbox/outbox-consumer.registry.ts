import { Injectable } from '@nestjs/common';
import type { Db } from '../../../db/kysely.js';
import type { JsonValue } from '../../../db/types.js';

export interface OutboxEvent {
  id: string;
  type: string;
  aggregateType: string | null;
  aggregateId: string | null;
  payload: JsonValue;
  attempts: number;
  createdAt: Date;
}

/**
 * A consumer of outbox events. `handle` runs inside the dispatcher's transaction for that one
 * event, together with marking it published: it must only write to the database (never call an
 * external system) and must be idempotent on `event.id`, because delivery is at-least-once.
 * Throwing rolls back everything the consumers did for the event and schedules a retry.
 */
export interface OutboxConsumer {
  readonly name: string;
  handle(trx: Db, event: OutboxEvent): Promise<void>;
}

/**
 * Event type → consumers. Lives in the platform layer with no dependencies, so higher layers
 * register their consumers here (at module init) without the dispatcher importing them.
 */
@Injectable()
export class OutboxConsumerRegistry {
  private readonly byType = new Map<string, OutboxConsumer[]>();

  register(types: readonly string[], consumer: OutboxConsumer): void {
    for (const type of types) {
      const list = this.byType.get(type) ?? [];
      if (list.some((c) => c.name === consumer.name)) {
        throw new Error(`Outbox consumer ${consumer.name} is already registered for ${type}`);
      }
      this.byType.set(type, [...list, consumer]);
    }
  }

  consumersFor(type: string): readonly OutboxConsumer[] {
    return this.byType.get(type) ?? [];
  }
}
