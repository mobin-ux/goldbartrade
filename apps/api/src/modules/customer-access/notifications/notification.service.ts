import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue } from '../../../db/types.js';
import { iso, okResult } from '../common/results.js';
import type { HandlerResult } from '../../platform/idempotency/idempotency.service.js';
import { OutboxConsumerRegistry, type OutboxConsumer, type OutboxEvent } from '../../platform/outbox/outbox-consumer.registry.js';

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
  'wallet.adjusted': 'WALLET_ADJUSTED',
  'order.completed': 'ORDER_COMPLETED',
  'order.rejected': 'ORDER_REJECTED',
  'order.expired': 'ORDER_EXPIRED',
  'customer.new_device': 'NEW_DEVICE_LOGIN',
};

/** Payload keys copied onto the notification (never PII: ids, amounts, states, reason codes). */
const SAFE_KEYS = ['depositId', 'withdrawalId', 'orderId', 'instrument', 'side', 'quantity', 'amountIrr', 'unit', 'direction', 'amount', 'reason', 'level', 'state', 'browser', 'system'] as const;

/**
 * Settings.dc.html's switches: which notification kinds each one silences. Kinds not listed here
 * (verification decisions, sign-ins from a new device) are always delivered.
 */
const KIND_PREFERENCE: ReadonlyArray<[RegExp, 'notify_transactions' | 'notify_price_alerts' | 'notify_news']> = [
  [/^(DEPOSIT|WITHDRAWAL|WALLET|ORDER|DELIVERY)_/, 'notify_transactions'],
  [/^PRICE_ALERT$/, 'notify_price_alerts'],
  [/^BROADCAST/, 'notify_news'],
];

/** The preference that silences this kind, or null when it always goes out. */
export function preferenceFor(kind: string): 'notify_transactions' | 'notify_price_alerts' | 'notify_news' | null {
  return KIND_PREFERENCE.find(([re]) => re.test(kind))?.[1] ?? null;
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

  /** Writes the notification unless the customer turned that kind off in Settings (then null). */
  async create(trx: Db, input: { customerId: string; kind: string; data: JsonValue; sourceEventId?: string | undefined }): Promise<string | null> {
    const pref = preferenceFor(input.kind);
    if (pref !== null) {
      const prefs = await trx.selectFrom('customer_preferences').select(pref).where('customer_id', '=', input.customerId).executeTakeFirst();
      if (prefs !== undefined && !prefs[pref]) return null;
    }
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
 * Outbox consumer: turns customer-facing outbox events into in-app notification rows. Run by the
 * worker's outbox dispatcher inside the event's transaction. Idempotent on the event id (unique
 * `source_event_id`), so at-least-once delivery is safe. SMS / push will be further consumers of
 * the same events (W-6).
 */
@Injectable()
export class NotificationOutboxConsumer implements OutboxConsumer, OnModuleInit {
  readonly name = 'customer-notifications';
  private readonly logger = new Logger('NotificationOutboxConsumer');

  constructor(
    @Inject(NotificationService) private readonly notifications: NotificationService,
    @Inject(OutboxConsumerRegistry) private readonly registry: OutboxConsumerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(Object.keys(NOTIFICATION_KINDS), this);
  }

  async handle(trx: Db, event: OutboxEvent): Promise<void> {
    const kind = NOTIFICATION_KINDS[event.type];
    const payload = event.payload;
    const customerId = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload['customerId'] : undefined;
    if (!kind || typeof customerId !== 'string') {
      // Same outcome as before the dispatcher (skipped), but now visible.
      this.logger.warn(`outbox event ${event.id} (${event.type}) has no customerId: no notification created`);
      return;
    }
    const record = payload as Record<string, JsonValue>;
    const data: Record<string, JsonValue> = {};
    for (const key of SAFE_KEYS) {
      const v = record[key];
      if (v !== undefined) data[key] = v;
    }
    await this.notifications.create(trx, { customerId, kind, data, sourceEventId: event.id });
  }
}
