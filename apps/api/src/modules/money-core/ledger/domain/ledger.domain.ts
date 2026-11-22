/**
 * Pure ledger domain: types, invariants and errors. No I/O.
 * Amounts are positive integers (bigint): Rial, milligrams of 750-equivalent gold, or coin pieces.
 */

export const LEDGER_UNITS = ['IRR', 'XAU750_MG', 'EMAMI_PC'] as const;
export type LedgerUnit = (typeof LEDGER_UNITS)[number];

export type EntrySide = 'debit' | 'credit';

export interface JournalLine {
  accountId: string;
  unit: LedgerUnit;
  side: EntrySide;
  /** Positive integer in the unit's smallest denomination. */
  amount: bigint;
}

export type JournalActor =
  | { type: 'customer'; id: string }
  | { type: 'staff'; id: string }
  | { type: 'system'; id?: string | undefined };

export interface JournalCausation {
  type: string;
  id: string;
}

export interface PostJournalInput {
  /** UUIDv7. Replaying the same key with the same lines returns the original journal. */
  idempotencyKey: string;
  type: string;
  causation?: JournalCausation | undefined;
  actor: JournalActor;
  lines: readonly JournalLine[];
  /** Set only by `reverseJournal`. */
  reversesJournalId?: string | undefined;
  /**
   * When true, after posting, fail if customer liabilities in a gold/coin unit would exceed the
   * company vault balance (coverage < 100%). Serialised per unit by an advisory lock.
   */
  enforceCoverage?: boolean | undefined;
}

export interface PostedJournal {
  journalId: string;
  humanNumber: bigint;
  /** True when the idempotency key was already used and nothing new was written. */
  replayed: boolean;
}

export const CUSTOMER_ACCOUNT_KINDS = [
  'available',
  'reserved_order',
  'reserved_withdrawal',
  'reserved_delivery',
] as const;
export type CustomerAccountKind = (typeof CUSTOMER_ACCOUNT_KINDS)[number];

/** Which customer account kinds exist per unit (brief §7). */
export const CUSTOMER_ACCOUNT_LAYOUT: Readonly<Record<LedgerUnit, readonly CustomerAccountKind[]>> = {
  IRR: ['available', 'reserved_order', 'reserved_withdrawal'],
  XAU750_MG: ['available', 'reserved_order', 'reserved_delivery'],
  EMAMI_PC: ['available', 'reserved_order', 'reserved_delivery'],
};

export type HoldReason = 'order' | 'withdrawal' | 'delivery';

export const HOLD_ACCOUNT_KIND: Readonly<Record<HoldReason, CustomerAccountKind>> = {
  order: 'reserved_order',
  withdrawal: 'reserved_withdrawal',
  delivery: 'reserved_delivery',
};

export function holdKindSupportsUnit(reason: HoldReason, unit: LedgerUnit): boolean {
  return CUSTOMER_ACCOUNT_LAYOUT[unit].includes(HOLD_ACCOUNT_KIND[reason]);
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class LedgerError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidJournalError extends LedgerError {
  constructor(message: string) {
    super('LEDGER_INVALID_JOURNAL', message);
  }
}

export class UnbalancedJournalError extends LedgerError {
  constructor(unit: LedgerUnit, debit: bigint, credit: bigint) {
    super('LEDGER_UNBALANCED', `Journal does not balance in ${unit}: debit ${debit} != credit ${credit}`);
  }
}

export class InsufficientFundsError extends LedgerError {
  constructor(readonly accountId: string) {
    super('LEDGER_INSUFFICIENT_FUNDS', `Account ${accountId} cannot go negative`);
  }
}

export class AccountNotFoundError extends LedgerError {
  constructor(accountId: string) {
    super('LEDGER_ACCOUNT_NOT_FOUND', `Ledger account not found: ${accountId}`);
  }
}

export class IdempotencyConflictError extends LedgerError {
  constructor(key: string) {
    super('LEDGER_IDEMPOTENCY_CONFLICT', `Idempotency key ${key} was already used with a different journal`);
  }
}

export class CoverageBreachError extends LedgerError {
  constructor(unit: LedgerUnit, vault: bigint, liabilities: bigint) {
    super(
      'LEDGER_COVERAGE_BREACH',
      `Coverage below 100% in ${unit}: vault ${vault} < customer liabilities ${liabilities}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Invariants
// ---------------------------------------------------------------------------

/** Throws unless the lines form a valid, per-unit balanced journal. */
export function assertValidJournalLines(lines: readonly JournalLine[]): void {
  if (lines.length < 2) {
    throw new InvalidJournalError('A journal needs at least two lines');
  }
  const debit = new Map<LedgerUnit, bigint>();
  const credit = new Map<LedgerUnit, bigint>();
  for (const line of lines) {
    if (typeof line.amount !== 'bigint' || line.amount <= 0n) {
      throw new InvalidJournalError('Line amounts must be positive integers (bigint)');
    }
    if (!LEDGER_UNITS.includes(line.unit)) {
      throw new InvalidJournalError(`Unknown unit ${String(line.unit)}`);
    }
    if (line.side !== 'debit' && line.side !== 'credit') {
      throw new InvalidJournalError(`Unknown side ${String(line.side)}`);
    }
    const bucket = line.side === 'debit' ? debit : credit;
    bucket.set(line.unit, (bucket.get(line.unit) ?? 0n) + line.amount);
  }
  for (const unit of new Set([...debit.keys(), ...credit.keys()])) {
    const d = debit.get(unit) ?? 0n;
    const c = credit.get(unit) ?? 0n;
    if (d !== c) {
      throw new UnbalancedJournalError(unit, d, c);
    }
  }
}

/** Signed effect of `lines` on each account's balance, given each account's normal side. */
export function balanceDeltas(
  lines: readonly JournalLine[],
  normalSideOf: (accountId: string) => EntrySide,
): Map<string, bigint> {
  const deltas = new Map<string, bigint>();
  for (const line of lines) {
    const signed = line.side === normalSideOf(line.accountId) ? line.amount : -line.amount;
    deltas.set(line.accountId, (deltas.get(line.accountId) ?? 0n) + signed);
  }
  return deltas;
}

/** Canonical, order-independent fingerprint of a journal's lines (idempotent-replay comparison). */
export function fingerprintLines(lines: readonly JournalLine[]): string {
  return lines
    .map((l) => `${l.accountId}|${l.unit}|${l.side}|${l.amount.toString()}`)
    .sort()
    .join(';');
}

export function oppositeSide(side: EntrySide): EntrySide {
  return side === 'debit' ? 'credit' : 'debit';
}
