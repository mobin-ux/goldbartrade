import type { LedgerUnit } from '../../../../db/types.js';
import type { Finding } from './day-reconciliation.js';

/**
 * Counterparty statements against the ledger (P5-14, P5-26). Every figure is signed the same way:
 * positive when the counterparty owes us, negative when we owe it.
 */
export interface CounterpartyPosition {
  counterpartyId: string;
  unit: LedgerUnit;
  /** From the journals of this counterparty's hedge trades before the cutoff. */
  derivedNet: bigint;
  /** The latest revision the counterparty stated for the day, or null when none was entered. */
  statedNet: bigint | null;
}

export const UNATTRIBUTED_PREFIX = 'unattributed:';
export const counterpartyRef = (counterpartyId: string, unit: LedgerUnit): string => `${counterpartyId}:${unit}`;

/** A statement is due for every unit with a balance; a stated figure must equal the derived one. */
export function counterpartyFindings(positions: readonly CounterpartyPosition[]): Finding[] {
  const findings: Finding[] = [];
  for (const p of positions) {
    const refKey = counterpartyRef(p.counterpartyId, p.unit);
    if (p.statedNet === null) {
      if (p.derivedNet !== 0n) findings.push({ kind: 'COUNTERPARTY_STATEMENT_MISSING', refKey, unit: p.unit, amount: 0n });
      continue;
    }
    const diff = p.statedNet - p.derivedNet;
    if (diff !== 0n) findings.push({ kind: 'COUNTERPARTY_DIFF', refKey, unit: p.unit, amount: diff });
  }
  return findings;
}

/**
 * The counterparties together must add up to the company counterparty accounts (receivable −
 * payable) per unit. A remainder means a journal moved them without a hedge trade.
 */
export function unattributedFindings(perUnit: ReadonlyArray<{ unit: LedgerUnit; ledgerNet: bigint; attributedNet: bigint }>): Finding[] {
  return perUnit
    .filter((u) => u.ledgerNet !== u.attributedNet)
    .map((u) => ({ kind: 'COUNTERPARTY_DIFF' as const, refKey: `${UNATTRIBUTED_PREFIX}${u.unit}`, unit: u.unit, amount: u.ledgerNet - u.attributedNet }));
}
