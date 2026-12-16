import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type DeliveryCreate,
  type DeliveryDay,
  type DeliveryOptions,
  type DeliveryView,
  type StaffDeliveryDetail,
  type StaffDeliveryHandOver,
  type StaffDeliveryList,
  type StaffDeliveryListQuery,
  type StaffDeliveryPiece,
  type StaffDeliveryPrepare,
  type StaffDeliveryRow,
} from '@sharghi/contracts';
import { sql, type Selectable, type UpdateObject } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { Database, DeliveriesTable, JsonValue } from '../../../../db/types.js';
import type { CustomerContext } from '../../../customer-access/common/customer-context.js';
import { maskMobile } from '../../../customer-access/common/identifiers.js';
import { concurrentModification, iso, mapDomainErrors, okResult, refusal } from '../../../customer-access/common/results.js';
import { sniffContentType, type CheckedUpload } from '../../../customer-access/common/uploads.js';
import { KycService } from '../../../customer-access/kyc-aml/application/kyc.service.js';
import { NotificationService } from '../../../customer-access/notifications/notification.service.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import type { JournalActor, LedgerUnit } from '../../../money-core/ledger/domain/ledger.domain.js';
import { lockCapacityGuard } from '../../../money-core/pricing/application/sell-capacity.js';
import { OBJECT_STORAGE_PORT, SMS_PORT, type ObjectStoragePort, type SmsPort } from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { generateOtpCode, hashOtp, otpMatches } from '../../../platform/identity-access/domain/otp.js';
import { IDENTITY_SECRETS, type IdentitySecrets } from '../../../platform/identity-access/infra/secrets.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { InventoryService, type PieceRow } from '../../inventory/application/inventory.service.js';
import { SafeAccessService } from '../../inventory/application/safe-access.service.js';
import type { TreasuryStaff } from '../../inventory/application/staff-actor.js';
import {
  deliveryCode,
  deliveryFeeIrr,
  deliveryStateMachine,
  parseBarSizes,
  parseFees,
  parseGallery,
  parseSlots,
  parseWeekdays,
  planCoinTake,
  type DeliveryFees,
  type GalleryInfo,
  type SlotTemplate,
} from '../domain/delivery.js';

type DeliveryRow = Selectable<DeliveriesTable>;

interface DeliveryConfig {
  sizes: bigint[];
  fees: DeliveryFees;
  slots: SlotTemplate[];
  capacity: number;
  bookingDays: number;
  weekdays: number[];
  leadHours: number;
  gallery: GalleryInfo;
  maxAttempts: number;
}

const OPEN_STATUSES = ['REQUESTED', 'READY'] as const;
/** How far ahead the slot search looks for open days (the board shows `delivery.booking_days` of them). */
const SEARCH_DAYS = 30;

const unitOf = (instrument: DeliveryRow['instrument_code']): LedgerUnit => (instrument === 'GOLD_750' ? 'XAU750_MG' : 'EMAMI_PC');
const vaultOf = (instrument: DeliveryRow['instrument_code']): string => (instrument === 'GOLD_750' ? 'vault_gold' : 'vault_coin');

export function deliveryView(r: DeliveryRow): DeliveryView {
  return {
    id: r.id,
    number: Number(r.number),
    code: deliveryCode(r.number),
    instrument: r.instrument_code,
    barSizeMg: r.bar_size_mg === null ? null : r.bar_size_mg.toString(),
    count: r.item_count,
    quantity: r.quantity.toString(),
    feeToman: (r.fee_irr / 10n).toString(),
    status: r.status,
    slotStart: r.slot_start.toISOString(),
    slotEnd: r.slot_end.toISOString(),
    createdAt: r.created_at.toISOString(),
    readyAt: iso(r.prepared_at),
    deliveredAt: iso(r.delivered_at),
    cancelledAt: iso(r.cancelled_at),
    cancelledBy: r.cancelled_by_type,
  };
}

function pieceOut(p: PieceRow): StaffDeliveryPiece {
  return {
    id: p.id,
    code: p.code,
    kind: p.kind === 'COIN_BATCH' ? 'COIN_BATCH' : 'DELIVERY_BAR',
    status: p.status,
    eq750Mg: p.eq750_mg === null ? null : p.eq750_mg.toString(),
    coinCount: p.coin_count === null ? null : p.coin_count.toString(),
    sealNumber: p.seal_number,
    location: p.location,
  };
}

/** Day of the Jalali month in Tehran now (1-based), for "this month" figures. */
function jalaliDayOfMonth(now: Date): number {
  const day = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { timeZone: 'Asia/Tehran', day: 'numeric' }).format(now);
  const n = Number.parseInt(day, 10);
  return Number.isSafeInteger(n) && n >= 1 && n <= 31 ? n : 1;
}

/**
 * Physical delivery (brief §12, Phase 6 slice b). Booking reserves the metal and takes the fee in
 * one journal; cancelling reverses it. Staff set specific bars / coins aside and a six-digit code
 * goes to the customer by SMS; the hand-over inside a dual-control OUTBOUND safe session posts
 * Dr customer reserved_delivery / Cr vault and the pieces leave inventory.
 */
@Injectable()
export class DeliveryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(SafeAccessService) private readonly safe: SafeAccessService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationService) private readonly notifications: NotificationService,
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  // -------------------------------------------------------------------------
  // Settings and slots
  // -------------------------------------------------------------------------
  private async config(db: Db): Promise<DeliveryConfig> {
    const s = this.settings;
    const [sizes, fees, slots, capacity, bookingDays, weekdays, leadHours, gallery, maxAttempts] = await Promise.all([
      s.getJson('delivery.bar_sizes_mg', db),
      s.getJson('delivery.fees_toman', db),
      s.getJson('delivery.slots', db),
      s.getInt('delivery.slot_capacity', db),
      s.getInt('delivery.booking_days', db),
      s.getJson('delivery.open_weekdays', db),
      s.getInt('delivery.min_lead_hours', db),
      s.getJson('delivery.gallery', db),
      s.getInt('delivery.code_max_attempts', db),
    ]);
    const barSizes = parseBarSizes(sizes);
    return {
      sizes: barSizes,
      fees: parseFees(fees, barSizes),
      slots: parseSlots(slots),
      capacity: Math.max(0, capacity),
      bookingDays: Math.max(0, bookingDays),
      weekdays: parseWeekdays(weekdays),
      leadHours: Math.max(0, leadHours),
      gallery: parseGallery(gallery),
      maxAttempts: Math.max(1, maxAttempts),
    };
  }

  /**
   * The next `booking_days` open gallery days (closed weekdays and market holidays skipped) with
   * their slots that start at least `leadHours` from now (database clock, Tehran dates).
   */
  private async offeredDays(db: Db, cfg: DeliveryConfig, leadHours: number): Promise<DeliveryDay[]> {
    if (cfg.slots.length === 0 || cfg.weekdays.length === 0 || cfg.bookingDays === 0) return [];
    const { rows } = await sql<{ day: string; start_at: Date; end_at: Date; booked: number }>`
      WITH clock AS (SELECT now() AS now, (now() AT TIME ZONE 'Asia/Tehran')::date AS today),
      open_days AS (
        SELECT (c.today + g)::date AS day
          FROM clock c, generate_series(0, ${SEARCH_DAYS}::int) g
         WHERE extract(dow FROM (c.today + g)::date)::int = ANY(${cfg.weekdays}::int[])
           AND NOT EXISTS (SELECT 1 FROM market_special_days m WHERE m.day = (c.today + g)::date AND m.kind = 'HOLIDAY')
      ),
      slots AS (
        SELECT o.day,
               ((o.day + s.st) AT TIME ZONE 'Asia/Tehran') AS start_at,
               ((o.day + s.en) AT TIME ZONE 'Asia/Tehran') AS end_at
          FROM open_days o
         CROSS JOIN unnest(${cfg.slots.map((x) => x.start)}::time[], ${cfg.slots.map((x) => x.end)}::time[]) AS s(st, en)
      )
      SELECT s.day::text AS day, s.start_at, s.end_at,
             (SELECT count(*)::int FROM deliveries d
               WHERE d.slot_start = s.start_at AND d.status IN ('REQUESTED', 'READY')) AS booked
        FROM slots s, clock c
       WHERE s.start_at >= c.now + ${leadHours} * interval '1 hour'
       ORDER BY s.start_at`.execute(db);
    const days: DeliveryDay[] = [];
    for (const r of rows) {
      let day = days[days.length - 1];
      if (!day || day.date !== r.day) {
        if (days.length === cfg.bookingDays) break;
        day = { date: r.day, slots: [] };
        days.push(day);
      }
      day.slots.push({ start: r.start_at.toISOString(), end: r.end_at.toISOString(), full: r.booked >= cfg.capacity });
    }
    return days;
  }

  /** The offered slot starting at `startIso`, locked against other bookings of the same slot. */
  private async takeSlot(
    trx: Db,
    cfg: DeliveryConfig,
    startIso: string,
    leadHours: number,
  ): Promise<{ start: Date; end: Date } | HandlerResult> {
    const wanted = new Date(startIso);
    if (Number.isNaN(wanted.getTime())) return refusal(422, ErrorCode.DELIVERY_SLOT_INVALID, 'Not a time slot on offer');
    const days = await this.offeredDays(trx, cfg, leadHours);
    const slot = days.flatMap((d) => d.slots).find((x) => x.start === wanted.toISOString());
    if (!slot) return refusal(422, ErrorCode.DELIVERY_SLOT_INVALID, 'Not a time slot on offer');
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`delivery-slot:${slot.start}`}, 0))`.execute(trx);
    const booked = await trx
      .selectFrom('deliveries')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('slot_start', '=', new Date(slot.start))
      .where('status', 'in', [...OPEN_STATUSES])
      .executeTakeFirstOrThrow();
    if (booked.n >= cfg.capacity) return refusal(409, ErrorCode.DELIVERY_SLOT_FULL, 'This time slot is full');
    return { start: new Date(slot.start), end: new Date(slot.end) };
  }

  private async balances(db: Db, customerId: string): Promise<(kind: string, unit: LedgerUnit) => bigint> {
    const rows = await db
      .selectFrom('ledger_accounts as a')
      .innerJoin('ledger_account_balances as b', 'b.account_id', 'a.id')
      .select(['a.kind', 'a.unit', 'b.balance'])
      .where('a.owner_type', '=', 'customer')
      .where('a.owner_id', '=', customerId)
      .execute();
    return (kind, unit) => rows.find((r) => r.kind === kind && r.unit === unit)?.balance ?? 0n;
  }

  // -------------------------------------------------------------------------
  // Customer
  // -------------------------------------------------------------------------
  async options(customerId: string): Promise<DeliveryOptions> {
    const db = this.db;
    const [cfg, bal] = await Promise.all([this.config(db), this.balances(db, customerId)]);
    const days = await this.offeredDays(db, cfg, cfg.leadHours);
    const fee = (v: bigint | null | undefined) => (v === null || v === undefined ? null : v.toString());
    return {
      open: cfg.fees.complete,
      gold: {
        availableMg: bal('available', 'XAU750_MG').toString(),
        sizes: cfg.sizes.map((size) => ({ sizeMg: size.toString(), feeToman: fee(cfg.fees.bars.get(size.toString())) })),
      },
      coin: { available: bal('available', 'EMAMI_PC').toString(), feeToman: fee(cfg.fees.coin) },
      cashAvailableToman: (bal('available', 'IRR') / 10n).toString(),
      maxItems: 100,
      gallery: cfg.gallery,
      days,
    };
  }

  async listForCustomer(customerId: string): Promise<DeliveryView[]> {
    const rows = await this.db
      .selectFrom('deliveries')
      .selectAll()
      .where('customer_id', '=', customerId)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(50)
      .execute();
    return rows.map(deliveryView);
  }

  async getForCustomer(customerId: string, id: string): Promise<{ delivery: DeliveryView; gallery: GalleryInfo } | null> {
    const row = await this.db.selectFrom('deliveries').selectAll().where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
    if (!row) return null;
    const cfg = await this.config(this.db);
    return { delivery: deliveryView(row), gallery: cfg.gallery };
  }

  async create(trx: Db, customer: CustomerContext, input: DeliveryCreate, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      if (customer.status !== 'ACTIVE') return refusal(403, ErrorCode.CUSTOMER_RESTRICTED, 'Account is restricted');
      if ((await this.kyc.getLevel(customer.id, trx)) === 'L0') {
        return refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Delivery needs a verified identity (checked at the counter)');
      }
      const cfg = await this.config(trx);
      if (!cfg.fees.complete) return refusal(409, ErrorCode.DELIVERY_UNAVAILABLE, 'Delivery is not available yet');
      const gold = input.instrument === 'GOLD_750';
      let perItem: bigint | null | undefined;
      let size: bigint | null = null;
      if (gold) {
        size = BigInt(input.barSizeMg ?? '0');
        if (!cfg.sizes.includes(size)) return refusal(422, ErrorCode.VALIDATION, 'That bar size is not on offer');
        perItem = cfg.fees.bars.get(size.toString());
      } else {
        perItem = cfg.fees.coin;
      }
      if (perItem === null || perItem === undefined) return refusal(409, ErrorCode.DELIVERY_UNAVAILABLE, 'Delivery is not available yet');
      const quantity = gold && size !== null ? size * BigInt(input.count) : BigInt(input.count);
      const feeIrr = deliveryFeeIrr(perItem, input.count);
      const unit = unitOf(input.instrument);

      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`delivery:${customer.id}`}, 0))`.execute(trx);
      const slot = await this.takeSlot(trx, cfg, input.slotStart, cfg.leadHours);
      if ('status' in slot) return slot;

      const accounts = await this.ledger.ensureCustomerAccounts(customer.id, trx);
      const metalId = accounts.byKey.get(`available:${unit}`);
      const reservedId = accounts.byKey.get(`reserved_delivery:${unit}`);
      const cashId = accounts.byKey.get('available:IRR');
      if (!metalId || !reservedId || !cashId) throw new Error('Customer accounts incomplete');
      if ((await this.ledger.lockBalance(metalId, trx)) < quantity) {
        return refusal(422, ErrorCode.INSUFFICIENT_FUNDS, gold ? 'Not enough gold for these bars' : 'Not enough coins');
      }
      if (feeIrr > 0n && (await this.ledger.lockBalance(cashId, trx)) < feeIrr) {
        return refusal(422, ErrorCode.INSUFFICIENT_FUNDS, 'Not enough cash for the delivery fee');
      }
      const id = uuidv7();
      const lines = [
        { accountId: metalId, unit, side: 'debit' as const, amount: quantity },
        { accountId: reservedId, unit, side: 'credit' as const, amount: quantity },
      ];
      if (feeIrr > 0n) {
        const revenueId = await this.ledger.getCompanyAccountId('delivery_fee_revenue', 'IRR', trx);
        lines.push(
          { accountId: cashId, unit: 'IRR', side: 'debit', amount: feeIrr },
          { accountId: revenueId, unit: 'IRR', side: 'credit', amount: feeIrr },
        );
      }
      const journal = await this.ledger.postJournal(
        { idempotencyKey: uuidv7(), type: 'DELIVERY_BOOK', causation: { type: 'delivery', id }, actor: { type: 'customer', id: customer.id }, lines },
        trx,
      );
      const row = await trx
        .insertInto('deliveries')
        .values({
          id,
          customer_id: customer.id,
          instrument_code: input.instrument,
          bar_size_mg: size,
          item_count: input.count,
          quantity,
          fee_irr: feeIrr,
          slot_start: slot.start,
          slot_end: slot.end,
          book_journal_id: journal.journalId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.append(
        {
          actorType: 'customer',
          actorId: customer.id,
          action: 'delivery.requested',
          entityType: 'delivery',
          entityId: id,
          after: { number: row.number.toString(), instrument: row.instrument_code, barSizeMg: size?.toString() ?? null, count: row.item_count, quantity: quantity.toString(), feeIrr: feeIrr.toString(), slotStart: slot.start.toISOString(), journalId: journal.journalId },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      return okResult(201, { delivery: deliveryView(row), gallery: cfg.gallery } as unknown as JsonValue);
    });
  }

  private lock(trx: Db, id: string): Promise<DeliveryRow | undefined> {
    return trx.selectFrom('deliveries').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private async update(trx: Db, row: DeliveryRow, patch: UpdateObject<Database, 'deliveries'>): Promise<DeliveryRow> {
    const updated = await trx
      .updateTable('deliveries')
      .set({ ...patch, version: row.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', row.id)
      .where('version', '=', row.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    return updated;
  }

  async cancelByCustomer(trx: Db, customer: CustomerContext, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const row = await this.lock(trx, id);
      if (!row || row.customer_id !== customer.id) return refusal(404, ErrorCode.NOT_FOUND, 'Delivery not found');
      if (!deliveryStateMachine.can(row.status, 'cancel')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Delivery is ${row.status}`);
      const cancelled = await this.cancelCore(trx, row, { type: 'customer', id: customer.id }, null, meta);
      return okResult(200, { delivery: deliveryView(cancelled) } as unknown as JsonValue);
    });
  }

  /** Releases set-aside pieces, reverses the booking journal (metal back, fee refunded) and closes the delivery. */
  private async cancelCore(
    trx: Db,
    row: DeliveryRow,
    by: { type: 'customer'; id: string } | { type: 'staff'; staff: TreasuryStaff },
    reason: string | null,
    meta: RequestMeta,
  ): Promise<DeliveryRow> {
    const actor: JournalActor = by.type === 'customer' ? { type: 'customer', id: by.id } : { type: 'staff', id: by.staff.id };
    if (row.status === 'READY') {
      await this.inventory.releaseFromDelivery(trx, by.type === 'staff' ? by.staff : { type: 'system', id: null }, row.id, meta);
    }
    const reversal = await this.ledger.reverseJournal(
      { idempotencyKey: uuidv7(), journalId: row.book_journal_id, actor, causation: { type: 'delivery', id: row.id } },
      trx,
    );
    const updated = await this.update(trx, row, {
      status: deliveryStateMachine.next(row.status, 'cancel'),
      cancel_journal_id: reversal.journalId,
      cancelled_by_type: by.type,
      cancelled_by: actor.id ?? null,
      cancelled_at: sql<Date>`now()`,
      cancel_reason: reason,
    });
    await this.audit.append(
      {
        actorType: by.type,
        actorId: actor.id ?? null,
        action: 'delivery.cancelled',
        entityType: 'delivery',
        entityId: row.id,
        before: { status: row.status },
        after: { status: updated.status, journalId: reversal.journalId, reason },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    if (by.type === 'staff') {
      await this.notifications.create(trx, { customerId: row.customer_id, kind: 'DELIVERY_CANCELLED', data: { deliveryId: row.id, number: Number(row.number) } });
    }
    return updated;
  }

  // -------------------------------------------------------------------------
  // Staff (AdminDelivery)
  // -------------------------------------------------------------------------
  private async stock(db: Db): Promise<{ barsBySize: Map<string, number>; coins: bigint }> {
    const [bars, coins] = await Promise.all([
      db
        .selectFrom('inventory_pieces')
        .select(['eq750_mg', sql<number>`count(*)::int`.as('n')])
        .where('kind', '=', 'DELIVERY_BAR')
        .where('status', '=', 'FREE')
        .groupBy('eq750_mg')
        .execute(),
      db
        .selectFrom('inventory_pieces')
        .select(sql<string>`COALESCE(SUM(coin_count), 0)::text`.as('n'))
        .where('kind', '=', 'COIN_BATCH')
        .where('status', '=', 'FREE')
        .where('seal_number', 'is not', null)
        .executeTakeFirstOrThrow(),
    ]);
    return { barsBySize: new Map(bars.map((b) => [(b.eq750_mg ?? 0n).toString(), b.n])), coins: BigInt(coins.n) };
  }

  private short(r: DeliveryRow, stock: { barsBySize: Map<string, number>; coins: bigint }): boolean {
    if (r.status !== 'REQUESTED') return false;
    if (r.instrument_code === 'GOLD_750') return (stock.barsBySize.get((r.bar_size_mg ?? 0n).toString()) ?? 0) < r.item_count;
    return stock.coins < r.quantity;
  }

  private staffRows(db: Db) {
    return db
      .selectFrom('deliveries as d')
      .innerJoin('customers as c', 'c.id', 'd.customer_id')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'd.customer_id')
      .selectAll('d')
      .select(['c.mobile_e164', 'p.first_name', 'p.last_name']);
  }

  private staffRow(
    r: DeliveryRow & { mobile_e164: string; first_name: string | null; last_name: string | null },
    stock: { barsBySize: Map<string, number>; coins: bigint },
  ): StaffDeliveryRow {
    return {
      ...deliveryView(r),
      customer: { id: r.customer_id, name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null, mobileMasked: maskMobile(r.mobile_e164) },
      stockShort: this.short(r, stock),
    };
  }

  async staffList(q: StaffDeliveryListQuery): Promise<StaffDeliveryList> {
    const db = this.db;
    let base = this.staffRows(db);
    if (q.status !== 'ALL') base = base.where('d.status', '=', q.status);
    // open work first, by slot; finished ones newest first
    const [rows, total, counts, stock, clock] = await Promise.all([
      base
        .orderBy(sql`CASE WHEN d.status IN ('REQUESTED', 'READY') THEN 0 ELSE 1 END`)
        .orderBy(sql`CASE WHEN d.status IN ('REQUESTED', 'READY') THEN d.slot_start END`, 'asc')
        .orderBy('d.created_at', 'desc')
        .offset(q.offset)
        .limit(q.limit)
        .execute(),
      (q.status === 'ALL' ? db.selectFrom('deliveries') : db.selectFrom('deliveries').where('status', '=', q.status))
        .select(sql<number>`count(*)::int`.as('n'))
        .executeTakeFirstOrThrow(),
      db.selectFrom('deliveries').select(['status', sql<number>`count(*)::int`.as('n')]).groupBy('status').execute(),
      this.stock(db),
      sql<{ now: Date }>`SELECT now() AS now`.execute(db),
    ]);
    const now = clock.rows[0]!.now;
    const monthDay = jalaliDayOfMonth(now);
    const [requested, ready, month] = await Promise.all([
      db.selectFrom('deliveries').selectAll().where('status', '=', 'REQUESTED').execute(),
      db
        .selectFrom('deliveries')
        .select([sql<number>`count(*)::int`.as('n'), sql<Date | null>`min(slot_start) FILTER (WHERE slot_start >= now())`.as('next')])
        .where('status', '=', 'READY')
        .executeTakeFirstOrThrow(),
      db
        .selectFrom('deliveries')
        .select([
          sql<number>`count(*)::int`.as('n'),
          sql<string>`COALESCE(SUM(quantity) FILTER (WHERE instrument_code = 'GOLD_750'), 0)::text`.as('gold'),
          sql<string>`COALESCE(SUM(quantity) FILTER (WHERE instrument_code = 'EMAMI_COIN'), 0)::text`.as('coins'),
        ])
        .where('status', '=', 'DELIVERED')
        .where('delivered_at', '>=', sql<Date>`((now() AT TIME ZONE 'Asia/Tehran')::date - ${monthDay - 1}::int)::timestamp AT TIME ZONE 'Asia/Tehran'`)
        .executeTakeFirstOrThrow(),
    ]);
    const count = (s: string) => counts.find((c) => c.status === s)?.n ?? 0;
    return {
      deliveries: rows.map((r) => this.staffRow(r, stock)),
      total: total.n,
      offset: q.offset,
      limit: q.limit,
      counts: {
        ALL: counts.reduce((a, c) => a + c.n, 0),
        REQUESTED: count('REQUESTED'),
        READY: count('READY'),
        DELIVERED: count('DELIVERED'),
        CANCELLED: count('CANCELLED'),
      },
      kpis: {
        requested: requested.length,
        requestedShort: requested.filter((r) => this.short(r, stock)).length,
        ready: ready.n,
        nextReadySlot: iso(ready.next),
        monthCount: month.n,
        monthGoldMg: month.gold,
        monthCoins: month.coins,
      },
    };
  }

  async staffDetail(id: string, db: Db = this.db): Promise<StaffDeliveryDetail | null> {
    const r = await this.staffRows(db).where('d.id', '=', id).executeTakeFirst();
    if (!r) return null;
    const [cfg, stock, bal, pieces, names] = await Promise.all([
      this.config(db),
      this.stock(db),
      this.balances(db, r.customer_id),
      db.selectFrom('inventory_pieces').selectAll().where('reserved_for_delivery_id', '=', id).orderBy('code').execute(),
      db
        .selectFrom('staff_users')
        .select(['id', 'display_name'])
        .where('id', 'in', [r.prepared_by, r.delivered_by].filter((x): x is string => x !== null).concat(['00000000-0000-0000-0000-000000000000']))
        .execute(),
    ]);
    let candidates: PieceRow[] = [];
    if (r.status === 'REQUESTED') {
      candidates =
        r.instrument_code === 'GOLD_750'
          ? await db
              .selectFrom('inventory_pieces')
              .selectAll()
              .where('kind', '=', 'DELIVERY_BAR')
              .where('status', '=', 'FREE')
              .where('eq750_mg', '=', r.bar_size_mg ?? 0n)
              .orderBy('code')
              .limit(50)
              .execute()
          : await db
              .selectFrom('inventory_pieces')
              .selectAll()
              .where('kind', '=', 'COIN_BATCH')
              .where('status', '=', 'FREE')
              .where('seal_number', 'is not', null)
              .orderBy('coin_count')
              .orderBy('code')
              .limit(50)
              .execute();
    }
    const open = r.status === 'REQUESTED' || r.status === 'READY';
    const days = open ? await this.offeredDays(db, cfg, 0) : [];
    const sessions = open ? (await this.safe.list(db)).active.filter((x) => x.state === 'OPEN' && x.purpose === 'OUTBOUND') : [];
    const name = (sid: string | null) => names.find((n) => n.id === sid)?.display_name ?? null;
    return {
      delivery: {
        ...this.staffRow(r, stock),
        customerAvailable: bal('available', unitOf(r.instrument_code)).toString(),
        pieces: pieces.map(pieceOut),
        codeSentAt: iso(r.code_sent_at),
        codeAttempts: r.code_attempts,
        codeMaxAttempts: cfg.maxAttempts,
        preparedByName: name(r.prepared_by),
        deliveredByName: name(r.delivered_by),
        cancelReason: r.cancel_reason,
        hasReceipt: r.receipt_object_key !== null,
      },
      candidates: candidates.map(pieceOut),
      gallery: cfg.gallery,
      days,
      safeSessions: sessions.map((x) => ({ id: x.id, note: x.note, openerName: x.openerName, confirmerName: x.confirmerName, openedAt: x.openedAt })),
    };
  }

  private async answer(trx: Db, id: string, after?: () => Promise<void>): Promise<HandlerResult> {
    return okResult(200, (await this.staffDetail(id, trx)) as unknown as JsonValue, after);
  }

  private async mobileOf(trx: Db, customerId: string): Promise<string> {
    const c = await trx.selectFrom('customers').select('mobile_e164').where('id', '=', customerId).executeTakeFirstOrThrow();
    return c.mobile_e164;
  }

  private newCode(id: string): { code: string; hash: string } {
    const code = generateOtpCode();
    return { code, hash: hashOtp(this.secrets.otpKey, `delivery:${id}`, code) };
  }

  /** REQUESTED → READY: set the bars / coins aside (P6-11, P6-12) and send the hand-over code. */
  async prepare(trx: Db, staff: TreasuryStaff, id: string, input: StaffDeliveryPrepare, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const row = await this.lock(trx, id);
      if (!row) return refusal(404, ErrorCode.NOT_FOUND, 'Delivery not found');
      if (!deliveryStateMachine.can(row.status, 'prepare')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Delivery is ${row.status}`);
      const ids = [...new Set(input.pieceIds)];
      if (ids.length !== input.pieceIds.length) return refusal(422, ErrorCode.DELIVERY_PIECES_INVALID, 'A piece is listed twice');
      const locked = await this.inventory.lockPieces(trx, ids);
      const byId = new Map(locked.map((p) => [p.id, p]));
      const pieces = ids.map((x) => byId.get(x));
      if (pieces.some((p) => p === undefined)) return refusal(422, ErrorCode.DELIVERY_PIECES_INVALID, 'A piece was not found');
      const chosen = pieces as PieceRow[];
      let setAside: PieceRow[];
      let sessionId: string | null = null;
      if (row.instrument_code === 'GOLD_750') {
        const fits = chosen.every((p) => p.kind === 'DELIVERY_BAR' && p.status === 'FREE' && p.eq750_mg === row.bar_size_mg);
        if (!fits || chosen.length !== row.item_count) {
          return refusal(422, ErrorCode.DELIVERY_PIECES_INVALID, `Choose ${row.item_count} free bar(s) whose 750-equivalent is exactly the size`);
        }
        setAside = chosen;
      } else {
        if (!chosen.every((p) => p.kind === 'COIN_BATCH' && p.status === 'FREE' && p.seal_number !== null && p.coin_count !== null)) {
          return refusal(422, ErrorCode.DELIVERY_PIECES_INVALID, 'Choose free sealed coin batches');
        }
        const plan = planCoinTake(chosen.map((p) => ({ id: p.id, count: p.coin_count ?? 0n })), row.quantity);
        if (!plan.ok) {
          return refusal(422, ErrorCode.DELIVERY_PIECES_INVALID, plan.reason === 'TOO_FEW' ? 'Too few coins in the batches chosen' : 'More batches than the coins need');
        }
        setAside = plan.whole.map((x) => byId.get(x)!);
        if (plan.split) {
          if (!input.safeSessionId) return refusal(409, ErrorCode.SAFE_SESSION_REQUIRED, 'Splitting a coin batch needs an open OUTBOUND safe session');
          if (!input.remainderSealNumber) return refusal(422, ErrorCode.VALIDATION, 'The coins going back need a new seal number');
          const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'OUTBOUND', staff.id);
          if (refused) return refused;
          sessionId = input.safeSessionId;
          const { taken } = await this.inventory.splitCoinBatch(
            trx,
            staff,
            byId.get(plan.split.id)!,
            { take: plan.split.take, remainderSealNumber: input.remainderSealNumber, safeSessionId: input.safeSessionId, deliveryId: row.id },
            meta,
          );
          setAside.push(taken);
        }
      }
      const reserved = await this.inventory.setAsideForDelivery(trx, staff, setAside, row.id, sessionId, meta);
      const { code, hash } = this.newCode(row.id);
      const updated = await this.update(trx, row, {
        status: deliveryStateMachine.next(row.status, 'prepare'),
        code_hash: hash,
        code_sent_at: sql<Date>`now()`,
        code_attempts: 0,
        prepared_by: staff.id,
        prepared_at: sql<Date>`now()`,
      });
      await this.audit.append(
        { actorType: 'staff', actorId: staff.id, action: 'delivery.prepared', entityType: 'delivery', entityId: row.id, before: { status: row.status }, after: { status: updated.status, pieces: reserved.map((p) => p.code), safeSessionId: sessionId }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      await this.notifications.create(trx, { customerId: row.customer_id, kind: 'DELIVERY_READY', data: { deliveryId: row.id, number: Number(row.number), slotStart: row.slot_start.toISOString() } });
      const mobile = await this.mobileOf(trx, row.customer_id);
      return this.answer(trx, row.id, async () => {
        await this.sms.sendOtp(mobile, code);
      });
    });
  }

  /** A fresh hand-over code (the old one stops working; wrong attempts start over). */
  async resendCode(trx: Db, staff: TreasuryStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const row = await this.lock(trx, id);
      if (!row) return refusal(404, ErrorCode.NOT_FOUND, 'Delivery not found');
      if (row.status !== 'READY') return refusal(409, ErrorCode.ILLEGAL_STATE, `Delivery is ${row.status}`);
      const cooldown = await this.settings.getInt('security.otp_resend_cooldown_seconds', trx);
      const recent = await trx
        .selectFrom('deliveries')
        .select('id')
        .where('id', '=', id)
        .where('code_sent_at', '>', sql<Date>`now() - ${cooldown} * interval '1 second'`)
        .executeTakeFirst();
      if (recent) return refusal(429, ErrorCode.RATE_LIMITED, 'Please wait before sending another code');
      const { code, hash } = this.newCode(row.id);
      await this.update(trx, row, { code_hash: hash, code_sent_at: sql<Date>`now()`, code_attempts: 0 });
      await this.audit.append(
        { actorType: 'staff', actorId: staff.id, action: 'delivery.code_resent', entityType: 'delivery', entityId: row.id, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      const mobile = await this.mobileOf(trx, row.customer_id);
      return this.answer(trx, row.id, async () => {
        await this.sms.sendOtp(mobile, code);
      });
    });
  }

  async reschedule(trx: Db, staff: TreasuryStaff, id: string, slotStart: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const row = await this.lock(trx, id);
      if (!row) return refusal(404, ErrorCode.NOT_FOUND, 'Delivery not found');
      if (row.status !== 'REQUESTED' && row.status !== 'READY') return refusal(409, ErrorCode.ILLEGAL_STATE, `Delivery is ${row.status}`);
      if (new Date(slotStart).getTime() === row.slot_start.getTime()) return this.answer(trx, row.id);
      const cfg = await this.config(trx);
      const slot = await this.takeSlot(trx, cfg, slotStart, 0);
      if ('status' in slot) return slot;
      await this.update(trx, row, { slot_start: slot.start, slot_end: slot.end });
      await this.audit.append(
        { actorType: 'staff', actorId: staff.id, action: 'delivery.rescheduled', entityType: 'delivery', entityId: row.id, before: { slotStart: row.slot_start.toISOString() }, after: { slotStart: slot.start.toISOString() }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      await this.notifications.create(trx, { customerId: row.customer_id, kind: 'DELIVERY_RESCHEDULED', data: { deliveryId: row.id, number: Number(row.number), slotStart: slot.start.toISOString() } });
      return this.answer(trx, row.id);
    });
  }

  async cancelByStaff(trx: Db, staff: TreasuryStaff, id: string, reason: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const row = await this.lock(trx, id);
      if (!row) return refusal(404, ErrorCode.NOT_FOUND, 'Delivery not found');
      if (!deliveryStateMachine.can(row.status, 'cancel')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Delivery is ${row.status}`);
      await this.cancelCore(trx, row, { type: 'staff', staff }, reason, meta);
      return this.answer(trx, row.id);
    });
  }

  /** The signed receipt goes to object storage BEFORE the transaction (content-addressed key). */
  async storeReceipt(id: string, upload: CheckedUpload): Promise<string> {
    const key = `delivery-receipts/${id}/${upload.sha256}`;
    await this.storage.putObject(key, upload.bytes, upload.contentType);
    return key;
  }

  /** READY → DELIVERED at the counter (brief §12): ID checked, code right, receipt scanned, inside OUTBOUND. */
  async handOver(trx: Db, staff: TreasuryStaff, id: string, input: StaffDeliveryHandOver, receiptKey: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const row = await this.lock(trx, id);
      if (!row) return refusal(404, ErrorCode.NOT_FOUND, 'Delivery not found');
      if (!deliveryStateMachine.can(row.status, 'hand_over')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Delivery is ${row.status}`);
      const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'OUTBOUND', staff.id);
      if (refused) return refused;
      const maxAttempts = await this.settings.getInt('delivery.code_max_attempts', trx);
      const deny = async (status: number, code: ErrorCode, reason: string): Promise<HandlerResult> => {
        await this.audit.append(
          { actorType: 'staff', actorId: staff.id, action: 'delivery.code_refused', entityType: 'delivery', entityId: row.id, after: { reason }, ip: meta.ip, userAgent: meta.userAgent },
          trx,
        );
        return refusal(status, code, code === ErrorCode.DELIVERY_CODE_LOCKED ? 'Too many wrong codes: send a new code' : 'The delivery code is not right');
      };
      if (row.code_attempts >= maxAttempts) return deny(429, ErrorCode.DELIVERY_CODE_LOCKED, 'locked');
      if (row.code_hash === null || !otpMatches(this.secrets.otpKey, `delivery:${row.id}`, input.code, row.code_hash)) {
        // returned, not thrown, so the attempt counter commits
        await this.update(trx, row, { code_attempts: row.code_attempts + 1 });
        return deny(422, ErrorCode.DELIVERY_CODE_INVALID, 'mismatch');
      }
      const pieces = await this.inventory.lockDeliveryPieces(trx, row.id);
      const fits =
        row.instrument_code === 'GOLD_750'
          ? pieces.length === row.item_count && pieces.every((p) => p.kind === 'DELIVERY_BAR' && p.eq750_mg === row.bar_size_mg)
          : pieces.every((p) => p.kind === 'COIN_BATCH') && pieces.reduce((a, p) => a + (p.coin_count ?? 0n), 0n) === row.quantity;
      if (!fits) return refusal(409, ErrorCode.DELIVERY_PIECES_INVALID, 'The pieces set aside no longer match the delivery');
      await lockCapacityGuard(trx, row.instrument_code);
      const unit = unitOf(row.instrument_code);
      const [reservedId, vaultId] = await Promise.all([
        this.ledger.getCustomerAccountId(row.customer_id, 'reserved_delivery', unit, trx),
        this.ledger.getCompanyAccountId(vaultOf(row.instrument_code), unit, trx),
      ]);
      const journal = await this.ledger.postJournal(
        {
          idempotencyKey: uuidv7(),
          type: 'DELIVERY_HANDOVER',
          causation: { type: 'delivery', id: row.id },
          actor: { type: 'staff', id: staff.id },
          lines: [
            { accountId: reservedId, unit, side: 'debit', amount: row.quantity },
            { accountId: vaultId, unit, side: 'credit', amount: row.quantity },
          ],
        },
        trx,
      );
      await this.inventory.handOverForDelivery(trx, staff, pieces, { deliveryId: row.id, journalId: journal.journalId, safeSessionId: input.safeSessionId }, meta);
      const updated = await this.update(trx, row, {
        status: deliveryStateMachine.next(row.status, 'hand_over'),
        deliver_journal_id: journal.journalId,
        delivered_by: staff.id,
        delivered_at: sql<Date>`now()`,
        safe_session_id: input.safeSessionId,
        receipt_object_key: receiptKey,
      });
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: staff.id,
          action: 'delivery.handed_over',
          entityType: 'delivery',
          entityId: row.id,
          before: { status: row.status },
          after: { status: updated.status, journalId: journal.journalId, pieces: pieces.map((p) => p.code), safeSessionId: input.safeSessionId, idChecked: true },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      await this.notifications.create(trx, { customerId: row.customer_id, kind: 'DELIVERY_DONE', data: { deliveryId: row.id, number: Number(row.number) } });
      return this.answer(trx, row.id);
    });
  }

  /** The signed receipt scan (viewing is audited). */
  async receipt(id: string, staffId: string, meta: RequestMeta): Promise<{ bytes: Uint8Array; contentType: string }> {
    const row = await this.db.selectFrom('deliveries').select(['receipt_object_key']).where('id', '=', id).executeTakeFirst();
    if (!row?.receipt_object_key) throw new ApiException(404, ErrorCode.NOT_FOUND, 'No receipt for this delivery');
    const bytes = await this.storage.getObject(row.receipt_object_key);
    if (!bytes) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Receipt file missing');
    await this.audit.append({ actorType: 'staff', actorId: staffId, action: 'delivery.receipt_viewed', entityType: 'delivery', entityId: id, ip: meta.ip, userAgent: meta.userAgent });
    return { bytes, contentType: sniffContentType(bytes) ?? 'application/octet-stream' };
  }
}
