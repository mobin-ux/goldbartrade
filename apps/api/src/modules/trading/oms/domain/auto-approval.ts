import { adverseMovePpm, asPpm, exceedsTolerance } from '@sharghi/money';
import type { InstrumentCode, JsonValue, TradeSide } from '../../../../db/types.js';

export interface AutoApprovalInput {
  instrument: InstrumentCode;
  side: TradeSide;
  quantity: bigint;
  totalIrr: bigint;
  autoCapMg: bigint;
  autoCapCoins: bigint;
  /** Session `orderCapMg` (e.g. Friday, P3-12); gold only. */
  sessionOrderCapMg: bigint | null;
  tolerancePpm: bigint;
  referenceMid: bigint;
  /** Latest market mid; null when none is known (never auto-approve blind). */
  currentMid: bigint | null;
  /** BUY: sell capacity with this order already counted as an open BUY. */
  capacity: bigint;
  /** BUY gold: `treasury.floors.minCompanyGoldMg`. */
  minCompanyGoldMg: bigint;
  /** SELL: company free cash (operating bank balance) before this order. */
  freeLiquidityIrr: bigint;
  /** SELL: `treasury.floors.freeLiquidityToman` in Rial. */
  liquidityFloorIrr: bigint;
  /** Customer is on the trade watch list (risk flag on the customer, brief §9). */
  customerWatched: boolean;
  /** P4-4: the last vault count left an OPEN COUNT_DIFF reconciliation item. */
  countOpenDiff: boolean;
  /** W-1: the nightly ledger verification left an OPEN finding (balance, unit sum or coverage). */
  ledgerOpenDiff: boolean;
  /** P4-7: exposure band or hedge-book limit breached. */
  exposureBreached: boolean;
}

export type RiskFlag =
  | 'COUNT_OPEN_DIFF'
  | 'LEDGER_DIFF'
  | 'EXPOSURE_LIMIT'
  | 'CUSTOMER_WATCH'
  | 'OVER_AUTO_CAP'
  | 'OVER_SESSION_CAP'
  | 'PRICE_MOVE'
  | 'NO_CURRENT_MID'
  | 'CAPACITY'
  | 'TREASURY_FLOOR'
  | 'LIQUIDITY';

export interface AutoApprovalDecision {
  approve: boolean;
  /** Every failed gate (plus the adverse move in ppm when known), stored on `orders.risk_flags`. */
  flags: Record<string, JsonValue>;
}

/**
 * Auto-approval gates (plan §3). All must hold; any failure sends the order to the desk with the
 * failed gates as risk flags. Market open, side enabled, quote live, KYC limits and balance are
 * checked before the order exists (they refuse the submit instead of queueing it).
 */
export function evaluateAutoApproval(input: AutoApprovalInput): AutoApprovalDecision {
  const flags: Record<string, JsonValue> = {};
  const set = (flag: RiskFlag, value: JsonValue = true): void => {
    flags[flag] = value;
  };

  if (input.countOpenDiff) set('COUNT_OPEN_DIFF');
  if (input.ledgerOpenDiff) set('LEDGER_DIFF');
  if (input.exposureBreached) set('EXPOSURE_LIMIT');
  if (input.customerWatched) set('CUSTOMER_WATCH');
  const cap = input.instrument === 'GOLD_750' ? input.autoCapMg : input.autoCapCoins;
  if (input.quantity > cap) set('OVER_AUTO_CAP');
  if (input.instrument === 'GOLD_750' && input.sessionOrderCapMg !== null && input.quantity > input.sessionOrderCapMg) {
    set('OVER_SESSION_CAP');
  }

  if (input.currentMid === null) {
    set('NO_CURRENT_MID');
  } else {
    const move = adverseMovePpm(input.side, input.referenceMid, input.currentMid);
    flags['adverseMovePpm'] = move.toString();
    if (exceedsTolerance(input.side, input.referenceMid, input.currentMid, asPpm(input.tolerancePpm))) {
      set('PRICE_MOVE');
    }
  }

  if (input.side === 'BUY') {
    if (input.capacity < 0n) set('CAPACITY');
    else if (input.instrument === 'GOLD_750' && input.capacity < input.minCompanyGoldMg) set('TREASURY_FLOOR');
  } else if (input.freeLiquidityIrr - input.totalIrr < input.liquidityFloorIrr) {
    set('LIQUIDITY');
  }

  const failed = Object.keys(flags).filter((k) => k !== 'adverseMovePpm');
  return { approve: failed.length === 0, flags };
}

/** What a customer's sale is paid from: free company cash (P5-1), and company money still in the customer-funds account. */
export interface SaleCash {
  freeLiquidityIrr: bigint;
  /** Customers' purchases leave company money there until it is swept; a sale uses it up first. */
  customerFundsExcessIrr: bigint;
  floorIrr: bigint;
}

/**
 * What settling a customer's sale would do to free company cash (P6-60). `SHORT`: the company does
 * not have the money, so nobody may settle it. `BELOW_FLOOR`: it has, but less than the liquidity
 * floor would remain, so a person with `approve_below_cash_floor` decides. The automatic gate above
 * stays stricter: it counts the whole sale against free cash.
 */
export function cashAfterSale(cash: SaleCash, totalIrr: bigint): 'ABOVE_FLOOR' | 'BELOW_FLOOR' | 'SHORT' {
  const cost = totalIrr - cash.customerFundsExcessIrr;
  if (cost <= 0n) return 'ABOVE_FLOOR'; // free cash is not touched
  const left = cash.freeLiquidityIrr - cost;
  if (left < 0n) return 'SHORT';
  return left < cash.floorIrr ? 'BELOW_FLOOR' : 'ABOVE_FLOOR';
}

/** Desk approval needs `approve_out_of_tolerance` when the adverse move exceeds tolerance. */
export function needsOutOfTolerancePermission(side: TradeSide, referenceMid: bigint, currentMid: bigint | null, tolerancePpm: bigint): boolean {
  if (currentMid === null) return true;
  return exceedsTolerance(side, referenceMid, currentMid, asPpm(tolerancePpm));
}
