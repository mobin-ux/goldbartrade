import type { StatementUnmatchedReason } from '@sharghi/contracts';
import type { StatementDirection, StatementMatchKind } from '../../../../db/types.js';

/**
 * Matching a bank-statement line to the company movement that recorded it (P5-20).
 *
 * A line is the bank's account of one real movement; the movement's ledger journal is ours. They
 * belong together when the movement carries the line's bank tracking number (P5-19), was recorded
 * on the line's real account (or on any account of that ledger kind, when the movement does not
 * name one), and its journal moved the line's ledger bank account by exactly the line's amount in
 * the line's direction. Anything else is left unmatched with the first reason that applies, so a
 * human sees why; nothing is matched on amount or date alone.
 */
export interface MatchLine {
  companyIban: string;
  direction: StatementDirection;
  amountIrr: bigint;
}

export interface MatchCandidate {
  kind: StatementMatchKind;
  id: string;
  /** `null` while the movement has no journal yet (a deposit not approved). */
  journalId: string | null;
  /** The real account the movement names on this ledger kind; `null` = any account of the kind. */
  accountIban: string | null;
  /**
   * Net movement of the journal on the line's ledger bank account, debit-positive (money in);
   * `null` when the journal does not touch that ledger account at all.
   */
  bankNetIrr: bigint | null;
  /** Another line already holds this journal on this side. */
  sideTaken: boolean;
}

export type MatchOutcome = { matched: true; candidate: MatchCandidate } | { matched: false; reason: StatementUnmatchedReason };

/** Bank accounts are assets: a debit in the ledger is money in, a CREDIT on the bank's statement. */
export function statementDirectionOf(bankNetIrr: bigint): StatementDirection {
  if (bankNetIrr === 0n) throw new RangeError('a journal that does not move the bank has no statement direction');
  return bankNetIrr > 0n ? 'CREDIT' : 'DEBIT';
}

export function matchStatementLine(line: MatchLine, candidates: readonly MatchCandidate[]): MatchOutcome {
  if (line.amountIrr <= 0n) throw new RangeError('statement amounts are positive');
  if (candidates.length === 0) return { matched: false, reason: 'NO_MOVEMENT' };

  const onAccount = candidates.filter((c) => c.accountIban === null || c.accountIban === line.companyIban);
  if (onAccount.length === 0) return { matched: false, reason: 'OTHER_ACCOUNT' };

  const posted = onAccount.filter((c) => c.journalId !== null);
  if (posted.length === 0) return { matched: false, reason: 'NOT_POSTED' };

  const touching = posted.filter((c) => c.bankNetIrr !== null && c.bankNetIrr !== 0n);
  if (touching.length === 0) return { matched: false, reason: 'OTHER_ACCOUNT' };

  const sameDirection = touching.filter((c) => statementDirectionOf(c.bankNetIrr!) === line.direction);
  if (sameDirection.length === 0) return { matched: false, reason: 'DIRECTION_MISMATCH' };

  const exact = sameDirection.filter((c) => absolute(c.bankNetIrr!) === line.amountIrr);
  if (exact.length === 0) return { matched: false, reason: 'AMOUNT_MISMATCH' };
  if (exact.length > 1) return { matched: false, reason: 'AMBIGUOUS' };

  const only = exact[0]!;
  if (only.sideTaken) return { matched: false, reason: 'ALREADY_MATCHED' };
  return { matched: true, candidate: only };
}

function absolute(v: bigint): bigint {
  return v < 0n ? -v : v;
}
