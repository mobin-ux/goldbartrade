import { Inject, Injectable } from '@nestjs/common';
import { INSTRUMENT_CODES, type StaffOrderBucket, type StaffOrderDetail, type StaffOrderList, type StaffOrderListQuery, type StaffOrderRow } from '@sharghi/contracts';
import { adverseMovePpm } from '@sharghi/money';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode, JsonValue, OrderState } from '../../../../db/types.js';
import { iso } from '../../../customer-access/common/results.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { needsOutOfTolerancePermission } from '../domain/auto-approval.js';
import { OrderService, type OrderRow } from './order.service.js';

export const BUCKET_STATES: Record<StaffOrderBucket, readonly OrderState[]> = {
  DESK: ['PENDING_REVIEW', 'CLAIMED', 'APPROVING'],
  COMPLETED: ['COMPLETED'],
  NOT_DONE: ['REJECTED', 'EXPIRED', 'FAILED'],
  MANUAL_REVIEW: ['MANUAL_REVIEW'],
};

type StaffRow = OrderRow & {
  first_name: string | null;
  last_name: string | null;
  kyc_level: 'L0' | 'L1' | 'L2' | 'L3' | null;
  claimed_by_name: string | null;
  decided_by_name: string | null;
};

const ordersFrom = (db: Db) => db.selectFrom('orders as o');
type OrdersQuery = ReturnType<typeof ordersFrom>;

function flagsOf(raw: JsonValue): Record<string, string | boolean> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function objectOf(raw: JsonValue): Record<string, JsonValue> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

/** `yyyy-mm-dd` Tehran day → the timestamptz at its local midnight. */
const tehranMidnight = (day: string) => sql<Date>`(${day}::date)::timestamp AT TIME ZONE 'Asia/Tehran'`;

/**
 * Staff read model of orders (AdminOrders / AdminOrderDetail). Read-only; every figure is the
 * stored one. Customer identifiers are limited to the name and id (no mobile / national ID).
 */
@Injectable()
export class StaffOrdersService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OrderService) private readonly orders: OrderService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  private filtered(q: Omit<StaffOrderListQuery, 'offset' | 'limit'>, withState: boolean): OrdersQuery {
    let query: OrdersQuery = ordersFrom(this.db);
    if (withState && q.state) query = query.where('o.state', '=', q.state);
    if (withState && q.bucket) query = query.where('o.state', 'in', BUCKET_STATES[q.bucket]);
    if (q.side) query = query.where('o.side', '=', q.side);
    if (q.instrument) query = query.where('o.instrument_code', '=', q.instrument);
    if (q.from) query = query.where('o.created_at', '>=', tehranMidnight(q.from));
    if (q.to) query = query.where('o.created_at', '<', sql<Date>`${tehranMidnight(q.to)} + interval '1 day'`);
    if (q.q) {
      const term = q.q.trim();
      if (/^SG-[0-9A-Fa-f]{12}$/.test(term)) query = query.where('o.human_code', '=', term.toUpperCase());
      else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(term)) {
        query = query.where((eb) => eb.or([eb('o.customer_id', '=', term), eb('o.id', '=', term)]));
      }
      else query = query.where(sql<boolean>`false`);
    }
    return query;
  }

  private rows(query: OrdersQuery) {
    return query
      .leftJoin('customer_profiles as p', 'p.customer_id', 'o.customer_id')
      .leftJoin('staff_users as s', 's.id', 'o.claimed_by')
      .leftJoin('staff_users as d', 'd.id', 'o.decided_by')
      .selectAll('o')
      .select(['p.first_name', 'p.last_name', 'p.kyc_level', 's.display_name as claimed_by_name', 'd.display_name as decided_by_name']);
  }

  private async mids(db: Db): Promise<Map<InstrumentCode, bigint | null>> {
    return new Map(await Promise.all(INSTRUMENT_CODES.map(async (i) => [i, await this.orders.currentMid(db, i)] as const)));
  }

  private view(r: StaffRow, mids: ReadonlyMap<InstrumentCode, bigint | null>, tolerancePpm: bigint): StaffOrderRow {
    const open = r.state === 'PENDING_REVIEW' || r.state === 'CLAIMED' || r.state === 'APPROVING' || r.state === 'MANUAL_REVIEW';
    const mid = open ? (mids.get(r.instrument_code) ?? null) : null;
    const name = [r.first_name, r.last_name].filter((p): p is string => !!p).join(' ');
    return {
      id: r.id,
      humanCode: r.human_code,
      customerId: r.customer_id,
      customerName: name === '' ? null : name,
      kycLevel: r.kyc_level ?? 'L0',
      instrument: r.instrument_code,
      side: r.side,
      state: r.state,
      quantity: r.quantity.toString(),
      priceToman: r.locked_price_toman.toString(),
      referenceMidToman: r.reference_mid_toman.toString(),
      feePpm: r.fee_ppm.toString(),
      notionalIrr: r.notional_irr.toString(),
      feeIrr: r.fee_irr.toString(),
      totalIrr: r.total_irr.toString(),
      reviewDeadline: r.review_deadline.toISOString(),
      claimedBy: r.claimed_by,
      claimedByName: r.claimed_by_name,
      claimedAt: iso(r.claimed_at),
      decidedBy: r.decided_by,
      decidedByName: r.decided_by_name,
      decidedAt: iso(r.decided_at),
      rejectReasonCode: r.reject_reason_code,
      riskFlags: flagsOf(r.risk_flags),
      autoApproved: r.auto_approved,
      adverseMovePpm: mid === null ? null : adverseMovePpm(r.side, r.reference_mid_toman, mid).toString(),
      withinTolerance: mid === null ? null : !needsOutOfTolerancePermission(r.side, r.reference_mid_toman, mid, tolerancePpm),
      journalId: r.journal_id,
      version: r.version,
      createdAt: r.created_at.toISOString(),
    };
  }

  async list(q: StaffOrderListQuery): Promise<StaffOrderList> {
    const base = this.filtered(q, true);
    const [rows, total, perState, completed, mids, tolerance] = await Promise.all([
      this.rows(base).orderBy('o.created_at', 'desc').orderBy('o.id', 'desc').offset(q.offset).limit(q.limit).execute(),
      base.select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow(),
      this.filtered(q, false).select(['o.state', sql<string>`count(*)::text`.as('n')]).groupBy('o.state').execute(),
      this.filtered(q, false)
        .where('o.state', '=', 'COMPLETED')
        .select([
          sql<string>`COALESCE(SUM(o.total_irr), 0)::text`.as('value'),
          sql<string>`count(*) FILTER (WHERE o.side = 'BUY')::text`.as('buys'),
          sql<string>`count(*) FILTER (WHERE o.side = 'SELL')::text`.as('sells'),
        ])
        .executeTakeFirstOrThrow(),
      this.mids(this.db),
      this.settings.getBigInt('trading.price_tolerance_ppm'),
    ]);
    const byState = new Map(perState.map((r) => [r.state as OrderState, Number(r.n)]));
    const count = (states: readonly OrderState[]) => states.reduce((n, s) => n + (byState.get(s) ?? 0), 0);
    return {
      orders: (rows as StaffRow[]).map((r) => this.view(r, mids, tolerance)),
      total: Number(total.n),
      offset: q.offset,
      limit: q.limit,
      counts: {
        all: [...byState.values()].reduce((a, b) => a + b, 0),
        DESK: count(BUCKET_STATES.DESK),
        COMPLETED: count(BUCKET_STATES.COMPLETED),
        NOT_DONE: count(BUCKET_STATES.NOT_DONE),
        MANUAL_REVIEW: count(BUCKET_STATES.MANUAL_REVIEW),
      },
      kpis: { completedValueIrr: completed.value, completedBuys: Number(completed.buys), completedSells: Number(completed.sells) },
    };
  }

  /** CSV export of the filtered list (first 5,000 rows); integer figures, no PII beyond the name. */
  async exportCsv(q: StaffOrderListQuery): Promise<string> {
    const rows = (await this.rows(this.filtered(q, true)).orderBy('o.created_at', 'desc').limit(5_000).execute()) as StaffRow[];
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const header = 'human_code,created_at,customer_id,customer_name,side,instrument,quantity,locked_price_toman,total_irr,fee_irr,state,decided_by,reject_reason';
    const lines = rows.map((r) =>
      [
        r.human_code,
        r.created_at.toISOString(),
        r.customer_id,
        [r.first_name, r.last_name].filter(Boolean).join(' '),
        r.side,
        r.instrument_code,
        r.quantity.toString(),
        r.locked_price_toman.toString(),
        r.total_irr.toString(),
        r.fee_irr.toString(),
        r.state,
        r.decided_by_name ?? (r.auto_approved ? 'system' : ''),
        r.reject_reason_code ?? '',
      ]
        .map(esc)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  async detail(id: string): Promise<StaffOrderDetail | null> {
    const row = (await this.rows(this.filtered({}, false).where('o.id', '=', id)).executeTakeFirst()) as StaffRow | undefined;
    if (!row) return null;
    const [mids, tolerance, quote, events, journals, entries, supervisoryEnabled] = await Promise.all([
      this.mids(this.db),
      this.settings.getBigInt('trading.price_tolerance_ppm'),
      this.db.selectFrom('quotes').select(['id', 'human_code', 'input_mode', 'created_at', 'expires_at']).where('id', '=', row.quote_id).executeTakeFirstOrThrow(),
      this.db
        .selectFrom('order_events as e')
        .leftJoin('staff_users as s', (j) => j.onRef('s.id', '=', 'e.actor_id').on('e.actor_type', '=', 'staff'))
        .select(['e.kind', 'e.actor_type', 'e.data_json', 'e.created_at', 's.display_name'])
        .where('e.order_id', '=', id)
        .orderBy('e.created_at')
        .orderBy('e.id')
        .execute(),
      this.db
        .selectFrom('ledger_journals')
        .select(['id', 'human_number', 'type', 'created_at'])
        .where('causation_type', '=', 'order')
        .where('causation_id', '=', id)
        .orderBy('created_at')
        .orderBy('human_number')
        .execute(),
      this.db
        .selectFrom('ledger_entries as le')
        .innerJoin('ledger_journals as j', 'j.id', 'le.journal_id')
        .innerJoin('ledger_accounts as a', 'a.id', 'le.account_id')
        .select(['le.journal_id', 'a.owner_type', 'a.kind', 'le.unit', 'le.side', 'le.amount'])
        .where('j.causation_type', '=', 'order')
        .where('j.causation_id', '=', id)
        .orderBy('le.id')
        .execute(),
      this.settings.getBool('trading.supervisory_enabled'),
    ]);
    return {
      order: this.view(row, mids, tolerance),
      rejectNote: row.reject_note,
      quote: { id: quote.id, humanCode: quote.human_code, inputMode: quote.input_mode, createdAt: quote.created_at.toISOString(), expiresAt: quote.expires_at.toISOString() },
      timeline: events.map((e) => ({
        kind: e.kind,
        actorType: e.actor_type,
        actorName: e.display_name,
        data: objectOf(e.data_json),
        createdAt: e.created_at.toISOString(),
      })),
      journals: journals.map((j) => ({
        id: j.id,
        humanNumber: j.human_number.toString(),
        type: j.type,
        createdAt: j.created_at.toISOString(),
        lines: entries
          .filter((e) => e.journal_id === j.id)
          .map((e) => ({ ownerType: e.owner_type, accountKind: e.kind, unit: e.unit, side: e.side, amount: e.amount.toString() })),
      })),
      supervisoryEnabled,
    };
  }
}
