import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import type { InstrumentCode } from '../../../../db/types.js';

export interface SellCapacity {
  instrument: InstrumentCode;
  unit: 'XAU750_MG' | 'EMAMI_PC';
  /** Physical T used below (P4-1): see `source`. */
  vault: bigint;
  /** Company vault ledger balance. */
  ledgerVault: bigint;
  /** Sum of backing pieces (eq750 mg / coins in sealed batches). */
  pieceBacked: bigint;
  backingPieces: number;
  /** `PIECES` once any piece of this unit has reached the safe; `LEDGER` before (Phase 3 source). */
  source: 'PIECES' | 'LEDGER';
  customerLiabilities: bigint;
  /** Metal promised to BUY orders that are open (not yet completed / released). */
  openBuyOrders: bigint;
  /** May be negative when customer holdings exceed the vault (coverage breach). */
  capacity: bigint;
}

const VAULT: Record<InstrumentCode, { unit: 'XAU750_MG' | 'EMAMI_PC'; kind: 'vault_gold' | 'vault_coin' }> = {
  GOLD_750: { unit: 'XAU750_MG', kind: 'vault_gold' },
  EMAMI_COIN: { unit: 'EMAMI_PC', kind: 'vault_coin' },
};

/**
 * Physical T (P4-1). Once pieces of the unit exist, T is the backing-piece sum, capped by the
 * ledger vault (intake journals keep the two equal; the cap means neither source can ever
 * overstate stock). Before any piece exists the Phase 3 ledger vault stays the source.
 */
export function physicalT(ledgerVault: bigint, pieceBacked: bigint, stockRows: bigint): { vault: bigint; source: 'PIECES' | 'LEDGER' } {
  if (stockRows === 0n) return { vault: ledgerVault, source: 'LEDGER' };
  return { vault: pieceBacked < ledgerVault ? pieceBacked : ledgerVault, source: 'PIECES' };
}

/**
 * How much the company can still sell to customers (P3-7, P4-1):
 *   capacity = T − Σ customer (available + reserved_order + reserved_delivery) − open BUY quantity
 * computed live from pieces, ledger balances and open orders. Open BUY orders hold IRR, not
 * metal, so their quantity is subtracted here until they complete or release.
 * Call inside the approving transaction after `lockCapacityGuard` so concurrent approvals serialise.
 */
export async function sellCapacity(db: Db, instrument: InstrumentCode): Promise<SellCapacity> {
  const { unit, kind } = VAULT[instrument];
  const gold = instrument === 'GOLD_750';
  const { rows } = await sql<{
    vault: bigint | null;
    liabilities: bigint | null;
    open_buy: bigint | null;
    piece_backed: bigint | null;
    backing_pieces: bigint | null;
    stock_rows: bigint | null;
  }>`
    SELECT
      (SELECT b.balance
         FROM ledger_account_balances b
         JOIN ledger_accounts a ON a.id = b.account_id
        WHERE a.owner_type = 'company' AND a.kind = ${kind} AND a.unit = ${unit}) AS vault,
      (SELECT COALESCE(SUM(b.balance), 0)::bigint
         FROM ledger_account_balances b
         JOIN ledger_accounts a ON a.id = b.account_id
        WHERE a.owner_type = 'customer' AND a.unit = ${unit}
          AND a.kind IN ('available', 'reserved_order', 'reserved_delivery')) AS liabilities,
      (SELECT COALESCE(SUM(o.quantity), 0)::bigint
         FROM orders o
        WHERE o.instrument_code = ${instrument} AND o.side = 'BUY'
          AND o.state IN ('PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'MANUAL_REVIEW')) AS open_buy,
      t.piece_backed, t.backing_pieces, t.stock_rows
    FROM (
      SELECT CASE WHEN ${gold}::boolean THEN gold_mg ELSE coins END AS piece_backed,
             CASE WHEN ${gold}::boolean THEN gold_pieces ELSE coin_batches END AS backing_pieces,
             CASE WHEN ${gold}::boolean THEN gold_stock_rows ELSE coin_stock_rows END AS stock_rows
        FROM inventory_backing_totals
    ) t`.execute(db);
  const row = rows[0];
  const ledgerVault = row?.vault ?? 0n;
  const pieceBacked = row?.piece_backed ?? 0n;
  const { vault, source } = physicalT(ledgerVault, pieceBacked, row?.stock_rows ?? 0n);
  const customerLiabilities = row?.liabilities ?? 0n;
  const openBuyOrders = row?.open_buy ?? 0n;
  return {
    instrument,
    unit,
    vault,
    ledgerVault,
    pieceBacked,
    backingPieces: Number(row?.backing_pieces ?? 0n),
    source,
    customerLiabilities,
    openBuyOrders,
    capacity: vault - customerLiabilities - openBuyOrders,
  };
}

/**
 * Settlement check for one open BUY of `quantity`: T − customer liabilities − quantity ≥ 0.
 * Other open BUY orders are not reserved against it (the first one approved wins, P3-47); the
 * `capacity` figure above stays the conservative auto-approval / desk-strip number.
 */
export function canSettleBuy(c: SellCapacity, quantity: bigint): boolean {
  return c.vault - c.customerLiabilities - quantity >= 0n;
}

/** Serialises capacity checks of one instrument for the rest of the transaction (brief §9). */
export async function lockCapacityGuard(trx: Db, instrument: InstrumentCode): Promise<void> {
  await trx.selectFrom('capacity_guards').select('instrument_code').where('instrument_code', '=', instrument).forUpdate().executeTakeFirstOrThrow();
}

/** Every guard at once, always in code order, so two transactions that need both cannot deadlock. */
export async function lockAllCapacityGuards(trx: Db): Promise<void> {
  await trx.selectFrom('capacity_guards').select('instrument_code').orderBy('instrument_code').forUpdate().execute();
}

/**
 * The guard of one customer trade. A BUY takes metal of one instrument. A SELL is paid from company
 * cash, which gold and coins share, so it takes every guard: otherwise a gold sale and a coin sale
 * at the same moment both see the same free cash and together break the liquidity floor.
 */
export async function lockTradeGuard(trx: Db, instrument: InstrumentCode, side: 'BUY' | 'SELL'): Promise<void> {
  await (side === 'BUY' ? lockCapacityGuard(trx, instrument) : lockAllCapacityGuards(trx));
}
