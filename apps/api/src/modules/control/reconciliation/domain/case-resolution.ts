import type { BankLedgerKind, CorrectionTemplate, ReconciliationCaseKind, ReconciliationCaseState, TreasuryTransferDirection } from '../../../../db/types.js';
import type { JournalLine } from '../../../money-core/ledger/domain/ledger.domain.js';

/**
 * Pure rules for resolving reconciliation cases and closing a day (ADR 0011, P5-22…P5-25).
 * Each check returns the reason it refuses, or the decided figures; the services only gather facts.
 */

export type CorrectionCounter = 'suspense' | 'expenses';
export type Refused = { refused: string };

/** Case kinds a bank correcting journal may fix (P5-25). */
export const BANK_CORRECTABLE_KINDS: readonly ReconciliationCaseKind[] = ['BANK_UNMATCHED_LINE', 'BANK_BALANCE_DIFF'];
/** Timing items that may be carried forward: bank lines and journals (P5-22), counterparty differences (P5-26). */
export const CARRY_FORWARD_KINDS: readonly ReconciliationCaseKind[] = ['BANK_UNMATCHED_LINE', 'BANK_UNMATCHED_JOURNAL', 'COUNTERPARTY_DIFF'];

const isLive = (state: ReconciliationCaseState): boolean => state === 'OPEN' || state === 'CARRIED_FORWARD';

/**
 * The template of a bank correction (P5-25). `amountIrr` is the case's signed figure: money the bank
 * shows in (+) or out (−) that the ledger does not have. The correction moves the bank account by
 * exactly that amount, so `bankNetIrr` (debit-positive) equals it.
 */
export function correctionTemplate(
  c: { kind: ReconciliationCaseKind; state: ReconciliationCaseState; amount: bigint },
  counter: CorrectionCounter,
): { template: CorrectionTemplate; bankNetIrr: bigint } | Refused {
  if (!BANK_CORRECTABLE_KINDS.includes(c.kind)) return { refused: `A ${c.kind} case is not corrected by a journal` };
  if (!isLive(c.state)) return { refused: 'The case is already resolved' };
  if (c.amount === 0n) return { refused: 'The case has no amount to correct' };
  if (c.amount > 0n) {
    // money in that we cannot place waits in suspense until it is identified
    return counter === 'suspense'
      ? { template: 'BANK_IN_TO_SUSPENSE', bankNetIrr: c.amount }
      : { refused: 'Money the bank shows in is booked against suspense' };
  }
  return { template: counter === 'expenses' ? 'BANK_OUT_TO_EXPENSES' : 'BANK_OUT_FROM_SUSPENSE', bankNetIrr: c.amount };
}

/** Lines of a bank correction: the bank account moves by `bankNetIrr`, the counter account takes the other side. */
export function correctionLines(bankNetIrr: bigint, accounts: { bank: string; counter: string }): JournalLine[] {
  if (bankNetIrr === 0n) throw new RangeError('a correction moves the bank');
  const amount = bankNetIrr < 0n ? -bankNetIrr : bankNetIrr;
  const [debit, credit] = bankNetIrr > 0n ? [accounts.bank, accounts.counter] : [accounts.counter, accounts.bank];
  return [
    { accountId: debit, unit: 'IRR', side: 'debit', amount },
    { accountId: credit, unit: 'IRR', side: 'credit', amount },
  ];
}

/** The bank ledger kind a correctable case concerns: the line's statement kind, or the proof's kind. */
export function correctionBankKind(kind: ReconciliationCaseKind, refKey: string, lineKind: BankLedgerKind | null): BankLedgerKind | null {
  if (kind === 'BANK_UNMATCHED_LINE') return lineKind;
  if (kind === 'BANK_BALANCE_DIFF' && (refKey === 'customer_funds_bank' || refKey === 'operating_bank')) return refKey;
  return null;
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new RangeError('dates must be YYYY-MM-DD');
  return Math.round(ms / 86_400_000);
}

/**
 * P5-22: a live timing item may be carried to a date after its business day, at most `maxDays`
 * past it. Carrying it again only moves the expected date within the same limit. Company
 * counterparty balances no hedge trade explains are never a timing item (P5-26).
 */
export function carryForwardCheck(
  c: { kind: ReconciliationCaseKind; state: ReconciliationCaseState; businessDate: string; refKey: string },
  expectedBy: string,
  maxDays: number,
): Refused | null {
  if (!CARRY_FORWARD_KINDS.includes(c.kind) || c.refKey.startsWith('unattributed:')) return { refused: `A ${c.kind} case is not a timing item` };
  if (!isLive(c.state)) return { refused: 'The case is already resolved' };
  const days = daysBetween(c.businessDate, expectedBy);
  if (days < 1) return { refused: 'The expected date must be after the business day' };
  if (days > maxDays) return { refused: `The expected date may be at most ${maxDays} day(s) after the business day` };
  return null;
}

/** P5-22: a carried case blocks the close of every day on or after its expected date. */
export function isOverdue(state: ReconciliationCaseState, carriedUntil: string | null, asOf: string): boolean {
  return state === 'CARRIED_FORWARD' && carriedUntil !== null && carriedUntil <= asOf;
}

/**
 * P5-24: a segregation case is settled by an executed transfer recorded after the day's cutoff that
 * covers it: a top-up of at least the shortfall, or a sweep of at least the excess above the allowance.
 */
export function transferCovers(
  c: { kind: ReconciliationCaseKind; state: ReconciliationCaseState; amount: bigint },
  t: { direction: TreasuryTransferDirection; amountIrr: bigint; executed: boolean; afterCutoff: boolean },
  maxExcessIrr: bigint,
): Refused | null {
  if (!isLive(c.state)) return { refused: 'The case is already resolved' };
  if (!t.executed) return { refused: 'The transfer has not been executed' };
  if (!t.afterCutoff) return { refused: 'The transfer was recorded before the cutoff, so the day already counts it' };
  if (c.kind === 'SEGREGATION_SHORTFALL') {
    if (t.direction !== 'TOP_UP_CUSTOMER_FUNDS') return { refused: 'A shortfall is covered by a top-up of the customer-funds account' };
    return t.amountIrr >= -c.amount ? null : { refused: 'The top-up is smaller than the shortfall' };
  }
  if (c.kind === 'SEGREGATION_EXCESS') {
    if (t.direction !== 'SWEEP_TO_OPERATING') return { refused: 'An excess is covered by a sweep to the operating account' };
    return t.amountIrr >= c.amount - maxExcessIrr ? null : { refused: 'The sweep is smaller than the excess above the allowance' };
  }
  return { refused: `A ${c.kind} case is not settled by a transfer` };
}

/** What blocks the close of a day (P5-6, P5-22); zero total means it may close. */
export interface DayBlockers {
  openCases: number;
  overdueCarried: number;
  ledgerFindings: number;
  inventoryItems: number;
}

export function blockingTotal(b: DayBlockers): number {
  return b.openCases + b.overdueCarried + b.ledgerFindings + b.inventoryItems;
}
