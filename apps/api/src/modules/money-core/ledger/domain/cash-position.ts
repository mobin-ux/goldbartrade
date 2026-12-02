/**
 * Company Rial position across the two real bank accounts (brief §10, P5-1). Pure and bigint-only.
 *
 * Customer trades move Rial between customers and the company inside the ledger without moving
 * money between the banks, so the customer-funds bank drifts away from what customers are owed:
 *   gap = customer-funds bank − customer Rial liabilities
 * A positive gap (excess) is company money that may be swept to the operating account; a negative
 * gap (shortfall) is money the operating account owes the customer-funds account.
 */
export interface CashPosition {
  /** `customer_funds_bank` ledger balance (debit-normal asset). */
  customerFundsBank: bigint;
  /** `operating_bank` ledger balance (debit-normal asset). */
  operatingBank: bigint;
  /** Sum of every customer Rial account: available + reserved_order + reserved_withdrawal. */
  customerLiabilities: bigint;
  /** `counterparty_cash_payable` balance: hedge cash still to be paid from the operating bank. */
  counterpartyCashPayable: bigint;
}

export function segregationGap(p: CashPosition): bigint {
  return p.customerFundsBank - p.customerLiabilities;
}

export function segregationShortfall(p: CashPosition): bigint {
  const gap = segregationGap(p);
  return gap < 0n ? -gap : 0n;
}

export function segregationExcess(p: CashPosition): bigint {
  const gap = segregationGap(p);
  return gap > 0n ? gap : 0n;
}

/**
 * Free company cash (P5-1, replaces the Phase 3 proxy P3-31): the operating balance, less what it
 * owes the customer-funds account and less hedge cash still payable. An excess in the
 * customer-funds account is NOT counted: it is only free once a sweep has really moved it.
 */
export function freeLiquidity(p: CashPosition): bigint {
  return p.operatingBank - segregationShortfall(p) - p.counterpartyCashPayable;
}

/** Excess still available to sweep after the sweeps already approved or requested. */
export function sweepableExcess(p: CashPosition, promisedSweeps: bigint): bigint {
  const left = segregationExcess(p) - promisedSweeps;
  return left > 0n ? left : 0n;
}
