import type { HedgeTradeView } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import type { HedgeTradeState } from '../../../../db/types.js';

export interface TradeViewFilter {
  ids?: readonly string[];
  counterpartyId?: string;
  state?: HedgeTradeState;
  offset?: number;
  limit?: number;
}

const s = (v: bigint | null): string | null => (v === null ? null : v.toString());
const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());

function pieceIdsOf(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** Hedge trades with both legs and their live allocations, newest first. */
export async function loadTradeViews(db: Db, f: TradeViewFilter = {}): Promise<{ trades: HedgeTradeView[]; total: number }> {
  if (f.ids && f.ids.length === 0) return { trades: [], total: 0 };
  let base = db.selectFrom('hedge_trades as t');
  if (f.ids) base = base.where('t.id', 'in', [...f.ids]);
  if (f.counterpartyId) base = base.where('t.counterparty_id', '=', f.counterpartyId);
  if (f.state) base = base.where('t.state', '=', f.state);
  const [rows, total] = await Promise.all([
    base
      .innerJoin('counterparties as c', 'c.id', 't.counterparty_id')
      .innerJoin('hedge_cash_legs as cl', 'cl.hedge_trade_id', 't.id')
      .innerJoin('hedge_gold_legs as gl', 'gl.hedge_trade_id', 't.id')
      .selectAll('t')
      .select([
        'c.name as cp_name',
        'cl.id as cl_id',
        'cl.direction as cl_direction',
        'cl.state as cl_state',
        'cl.amount_irr as cl_amount',
        'cl.settled_at as cl_settled_at',
        'cl.journal_id as cl_journal_id',
        'cl.tracking_number as cl_tracking',
        'gl.id as gl_id',
        'gl.direction as gl_direction',
        'gl.state as gl_state',
        'gl.expected_qty as gl_expected',
        'gl.actual_qty as gl_actual',
        'gl.discrepancy_qty as gl_discrepancy',
        'gl.tolerance_qty as gl_tolerance',
        'gl.piece_ids as gl_pieces',
        'gl.delivered_at as gl_delivered_at',
      ])
      .orderBy('t.created_at', 'desc')
      .orderBy('t.human_code', 'desc')
      .offset(f.offset ?? 0)
      .limit(f.limit ?? 50)
      .execute(),
    base.select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow(),
  ]);
  const ids = rows.map((r) => r.id);
  const allocations =
    ids.length === 0
      ? []
      : await db
          .selectFrom('hedge_allocations as a')
          .innerJoin('orders as o', 'o.id', 'a.order_id')
          .select(['a.id', 'a.hedge_trade_id', 'a.order_id', 'o.human_code', 'a.quantity', 'a.created_at'])
          .where('a.hedge_trade_id', 'in', ids)
          .where('a.released_at', 'is', null)
          .orderBy('a.created_at')
          .orderBy('a.id')
          .execute();
  const trades = rows.map((r): HedgeTradeView => {
    const mine = allocations.filter((a) => a.hedge_trade_id === r.id);
    return {
      id: r.id,
      humanCode: r.human_code,
      counterpartyId: r.counterparty_id,
      counterpartyName: r.cp_name,
      side: r.side,
      instrument: r.instrument_code,
      unit: r.unit,
      quantity: r.quantity.toString(),
      priceToman: r.price_toman.toString(),
      feePpm: r.fee_ppm.toString(),
      notionalIrr: r.notional_irr.toString(),
      feeIrr: r.fee_irr.toString(),
      totalIrr: r.total_irr.toString(),
      purposeCode: r.purpose_code,
      state: r.state,
      settlementDueAt: r.settlement_due_at.toISOString(),
      note: r.note,
      createdBy: r.created_by,
      createdAt: r.created_at.toISOString(),
      version: r.version,
      cashLeg: {
        id: r.cl_id,
        direction: r.cl_direction,
        state: r.cl_state,
        amountIrr: r.cl_amount.toString(),
        settledAt: isoOrNull(r.cl_settled_at),
        journalId: r.cl_journal_id,
        trackingNumber: r.cl_tracking,
      },
      goldLeg: {
        id: r.gl_id,
        direction: r.gl_direction,
        state: r.gl_state,
        expectedQty: r.gl_expected.toString(),
        actualQty: s(r.gl_actual),
        discrepancyQty: s(r.gl_discrepancy),
        toleranceQty: s(r.gl_tolerance),
        pieceIds: pieceIdsOf(r.gl_pieces),
        deliveredAt: isoOrNull(r.gl_delivered_at),
      },
      allocations: mine.map((a) => ({ id: a.id, orderId: a.order_id, orderCode: a.human_code, quantity: a.quantity.toString(), createdAt: a.created_at.toISOString() })),
      allocatedQty: mine.reduce((sum, a) => sum + a.quantity, 0n).toString(),
    };
  });
  return { trades, total: Number(total.n) };
}
