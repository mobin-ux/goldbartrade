import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ErrorCode, type PriceAlertCreate, type PriceAlertDirection } from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import { ApiException } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { InstrumentCode, JsonValue, PriceAlertsTable } from '../../../db/types.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../platform/idempotency/idempotency.service.js';
import { OutboxConsumerRegistry, type OutboxConsumer, type OutboxEvent } from '../../platform/outbox/outbox-consumer.registry.js';
import { SettingsService } from '../../platform/settings/settings.service.js';
import { iso, okResult } from '../common/results.js';
import { NotificationService } from '../notifications/notification.service.js';

type AlertRow = Selectable<PriceAlertsTable>;
interface Meta {
  ip: string | null;
  userAgent: string | null;
}

export const MAX_ACTIVE_KEY = 'alerts.max_active_per_customer';

function view(r: AlertRow): JsonValue {
  return {
    id: r.id,
    instrument: r.instrument_code,
    direction: r.direction,
    targetToman: r.target_toman.toString(),
    active: r.active,
    createdAt: r.created_at.toISOString(),
    triggeredAt: iso(r.triggered_at),
    triggeredPriceToman: r.triggered_price_toman === null ? null : r.triggered_price_toman.toString(),
  };
}

/** True when the price is already on the alert's side of the target (it would fire at once). */
export function crossed(direction: PriceAlertDirection, targetToman: bigint, priceToman: bigint): boolean {
  return direction === 'ABOVE' ? priceToman >= targetToman : priceToman <= targetToman;
}

/**
 * Customer price alerts (PriceAlert.dc.html). An alert watches the published BUY price; it may be
 * turned on only while the price is still on the other side of its target, so it never fires the
 * moment it is set. Alerts hold no money and change no balance.
 */
@Injectable()
export class PriceAlertService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(customerId: string): Promise<JsonValue> {
    const [rows, maxActive] = await Promise.all([
      this.db
        .selectFrom('price_alerts')
        .selectAll()
        .where('customer_id', '=', customerId)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(100)
        .execute(),
      this.settings.getInt(MAX_ACTIVE_KEY),
    ]);
    return { alerts: rows.map(view), maxActive };
  }

  async create(trx: Db, customerId: string, input: PriceAlertCreate, meta: Meta): Promise<HandlerResult> {
    const target = BigInt(input.targetToman);
    await this.lockCustomer(trx, customerId);
    await this.checkRoom(trx, customerId);
    await this.checkNotCrossed(trx, input.instrument, input.direction, target);
    const row = await trx
      .insertInto('price_alerts')
      .values({ customer_id: customerId, instrument_code: input.instrument, direction: input.direction, target_toman: target })
      .returningAll()
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customerId,
        action: 'price_alert.created',
        entityType: 'price_alert',
        entityId: row.id,
        after: { instrument: row.instrument_code, direction: row.direction, targetToman: row.target_toman.toString() },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(201, { alert: view(row) });
  }

  /** Turn one of the customer's alerts on or off; turning on clears its last trigger. */
  async setActive(trx: Db, customerId: string, alertId: string, active: boolean, meta: Meta): Promise<HandlerResult> {
    await this.lockCustomer(trx, customerId);
    const row = await trx
      .selectFrom('price_alerts')
      .selectAll()
      .where('id', '=', alertId)
      .where('customer_id', '=', customerId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Price alert not found');
    if (row.active === active) return okResult(200, { alert: view(row) });
    if (active) {
      await this.checkRoom(trx, customerId);
      await this.checkNotCrossed(trx, row.instrument_code, row.direction, row.target_toman);
    }
    const updated = await trx
      .updateTable('price_alerts')
      .set({
        active,
        updated_at: sql<Date>`now()`,
        ...(active ? { triggered_at: null, triggered_price_toman: null } : {}),
      })
      .where('id', '=', row.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customerId,
        action: active ? 'price_alert.enabled' : 'price_alert.disabled',
        entityType: 'price_alert',
        entityId: row.id,
        before: { active: row.active },
        after: { active },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(200, { alert: view(updated) });
  }

  /** Serialises one customer's alert changes, so the active-alert cap cannot be raced past. */
  private async lockCustomer(trx: Db, customerId: string): Promise<void> {
    await sql`SELECT pg_advisory_xact_lock(hashtext('price_alerts'), hashtext(${customerId}))`.execute(trx);
  }

  private async checkRoom(trx: Db, customerId: string): Promise<void> {
    const max = await this.settings.getInt(MAX_ACTIVE_KEY, trx);
    const { n } = await trx
      .selectFrom('price_alerts')
      .select(sql<string>`count(*)::text`.as('n'))
      .where('customer_id', '=', customerId)
      .where('active', '=', true)
      .executeTakeFirstOrThrow();
    if (Number(n) >= max) {
      throw new ApiException(409, ErrorCode.LIMIT_EXCEEDED, `At most ${max} price alerts may be on at once`, { max });
    }
  }

  private async checkNotCrossed(trx: Db, instrument: InstrumentCode, direction: PriceAlertDirection, target: bigint): Promise<void> {
    const latest = await trx
      .selectFrom('published_prices')
      .select('customer_buy_toman')
      .where('instrument_code', '=', instrument)
      .orderBy('published_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (!latest) throw new ApiException(409, ErrorCode.PRICE_STALE, `No published price for ${instrument} yet`);
    if (crossed(direction, target, latest.customer_buy_toman)) {
      throw new ApiException(422, ErrorCode.ALERT_TARGET_REACHED, 'The price is already past this target', {
        priceToman: latest.customer_buy_toman.toString(),
      });
    }
  }
}

/** `price.published` payload fields this consumer reads. */
function publishedPayload(payload: JsonValue): { instrument: InstrumentCode; buy: bigint } | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const instrument = payload['instrument'];
  const buy = payload['customerBuyToman'];
  if ((instrument !== 'GOLD_750' && instrument !== 'EMAMI_COIN') || typeof buy !== 'string' || !/^[0-9]+$/.test(buy)) return null;
  return { instrument, buy: BigInt(buy) };
}

/**
 * Outbox consumer for `price.published`: every active alert the new BUY price has crossed turns
 * itself off and leaves one PRICE_ALERT notification (in-app only, P6-3). Runs in the event's
 * transaction; the UPDATE only takes rows that are still active, so a redelivered event finds
 * nothing left to do.
 */
@Injectable()
export class PriceAlertOutboxConsumer implements OutboxConsumer, OnModuleInit {
  readonly name = 'price-alerts';

  constructor(
    @Inject(NotificationService) private readonly notifications: NotificationService,
    @Inject(OutboxConsumerRegistry) private readonly registry: OutboxConsumerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(['price.published'], this);
  }

  async handle(trx: Db, event: OutboxEvent): Promise<void> {
    const published = publishedPayload(event.payload);
    if (!published) return;
    const { instrument, buy } = published;
    const fired = await trx
      .updateTable('price_alerts')
      .set({ active: false, triggered_at: sql<Date>`now()`, triggered_price_toman: buy, updated_at: sql<Date>`now()` })
      .where('instrument_code', '=', instrument)
      .where('active', '=', true)
      .where((eb) =>
        eb.or([
          eb.and([eb('direction', '=', 'ABOVE'), eb('target_toman', '<=', buy)]),
          eb.and([eb('direction', '=', 'BELOW'), eb('target_toman', '>=', buy)]),
        ]),
      )
      .returning(['id', 'customer_id', 'direction', 'target_toman'])
      .execute();
    for (const a of fired) {
      await this.notifications.create(trx, {
        customerId: a.customer_id,
        kind: 'PRICE_ALERT',
        data: { alertId: a.id, instrument, direction: a.direction, targetToman: a.target_toman.toString(), priceToman: buy.toString() },
      });
    }
  }
}
