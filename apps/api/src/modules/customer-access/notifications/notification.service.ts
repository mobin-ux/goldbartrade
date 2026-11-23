import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue } from '../../../db/types.js';
import { iso, okResult } from '../common/results.js';
import type { HandlerResult } from '../../platform/idempotency/idempotency.service.js';

/** Outbox event type -> customer notification kind (rendered with i18n copy on the client). */
export const NOTIFICATION_KINDS: Readonly<Record<string, string>> = {
  'deposit.submitted': 'DEPOSIT_SUBMITTED',
  'deposit.approved': 'DEPOSIT_APPROVED',
  'deposit.rejected': 'DEPOSIT_REJECTED',
  'withdrawal.requested': 'WITHDRAWAL_REQUESTED',
  'withdrawal.paid': 'WITHDRAWAL_PAID',
  'withdrawal.returned': 'WITHDRAWAL_RETURNED',
  'withdrawal.cancelled': 'WITHDRAWAL_CANCELLED',
  'kyc.decided': 'KYC_DECIDED',
  'order.completed': 'ORDER_COMPLETED',
  'order.rejected': 'ORDER_REJECTED',
  'order.expired': 'ORDER_EXPIRED',
};

/** Payload keys copied onto the notification (never PII: ids, amounts, states, reason codes). */
const SAFE_KEYS = ['depositId', 'withdrawalId', 'orderId', 'instrument', 'side', 'quantity', 'amountIrr', 'reason', 'level', 'state'] as const;

interface OutboxRow {
  id: string;
  type: string;
  payload_json: JsonValue;
}

@Injectable()
export class NotificationService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async list(customerId: string, limit = 50): Promise<{ notifications: JsonValue[]; unread: number }> {
    const capped = Math.min(Math.max(limit, 1), 200);
    const [rows, unread] = await Promise.all([
      this.db
        .selectFrom('customer_notifications')
        .select(['id', 'kind', 'data_json', 'read_at', 'created_at'])
        .where('customer_id', '=', customerId)
        .orderBy('created_at', 'desc')
        .limit(capped)
        .execute(),
      this.db
        .selectFrom('customer_notifications')
        .select(sql<string>`count(*)::text`.as('n'))
        .where('customer_id', '=', customerId)
        .where('read_at', 'is', null)
        .executeTakeFirstOrThrow(),
    ]);
    return {
      notifications: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        data: r.data_json,
        readAt: iso(r.read_at),
        createdAt: r.created_at.toISOString(),
      })),
      unread: Number(unread.n),
    };
  }

  async create(trx: Db, input: { customerId: string; kind: string; data: JsonValue; sourceEventId?: string | undefined }): Promise<string | null> {
    const row = await trx
      .insertInto('customer_notifications')
      .values({
        customer_id: input.customerId,
        kind: input.kind,
        data_json: JSON.stringify(input.data),
        source_event_id: input.sourceEventId ?? null,
      })
      .onConflict((oc) => oc.column('source_event_id').doNothing())
      .returning('id')
      .executeTakeFirst();
    return row?.id ?? null;
  }

  async readAll(trx: Db, customerId: string): Promise<HandlerResult> {
    const res = await trx
      .updateTable('customer_notifications')
      .set({ read_at: sql<Date>`now()` })
      .where('customer_id', '=', customerId)
      .where('read_at', 'is', null)
      .executeTakeFirst();
    return okResult(200, { updated: Number(res.numUpdatedRows) });
  }
}

/**
 * Outbox consumer STUB: turns customer-facing outbox events into notification rows. Idempotent
 * on the event id (unique `source_event_id`), so at-least-once delivery is safe. Until the worker
 * dispatcher lands it is drained on demand (`drain`), e.g. before listing notifications; it does
 * not mark events as published because other consumers (SMS, push) will share them.
 */
@Injectable()
export class NotificationOutboxConsumer {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(NotificationService) private readonly notifications: NotificationService,
  ) {}

  async handle(trx: Db, event: OutboxRow): Promise<boolean> {
    const kind = NOTIFICATION_KINDS[event.type];
    const payload = event.payload_json;
    if (!kind || typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      return false;
    }
    const customerId = payload['customerId'];
    if (typeof customerId !== 'string') {
      return false;
    }
    const data: Record<string, JsonValue> = {};
    for (const key of SAFE_KEYS) {
      const v = payload[key];
      if (v !== undefined) data[key] = v;
    }
    return (await this.notifications.create(trx, { customerId, kind, data, sourceEventId: event.id })) !== null;
  }

  /** Process pending customer-facing events (optionally for one customer). Returns rows created. */
  async drain(customerId?: string, limit = 200): Promise<number> {
    let q = this.db
      .selectFrom('outbox_events as e')
      .leftJoin('customer_notifications as n', 'n.source_event_id', 'e.id')
      .select(['e.id', 'e.type', 'e.payload_json'])
      .where('e.type', 'in', Object.keys(NOTIFICATION_KINDS))
      .where('n.id', 'is', null)
      .orderBy('e.created_at')
      .limit(limit);
    if (customerId) {
      q = q.where(sql<boolean>`e.payload_json->>'customerId' = ${customerId}`);
    }
    const events = await q.execute();
    let created = 0;
    for (const e of events) {
      if (await this.handle(this.db, e)) created += 1;
    }
    return created;
  }
}
