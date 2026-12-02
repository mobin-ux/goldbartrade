import type { StatementDirection } from '../../../../db/types.js';

export interface StatementHeader {
  companyIban: string;
  periodFrom: Date;
  periodTo: Date;
  openingBalanceIrr: bigint;
  closingBalanceIrr: bigint;
}

export interface StatementLineFacts {
  trackingNumber: string;
  direction: StatementDirection;
  amountIrr: bigint;
  occurredAt: Date;
  companyIban: string;
}

export interface StatementTotals {
  creditTotalIrr: bigint;
  debitTotalIrr: bigint;
}

export type StatementCheck = { ok: true; totals: StatementTotals } | { ok: false; message: string };

/**
 * A v2 statement (P5-20) is accepted only when it is internally consistent: a real period, every
 * line on the stated account and inside `[periodFrom, periodTo)`, no tracking number twice, and the
 * bank's own arithmetic `opening + credits − debits = closing`. Line numbers in messages count the
 * CSV header as line 1.
 */
export function checkStatement(header: StatementHeader, lines: readonly StatementLineFacts[]): StatementCheck {
  if (header.periodFrom.getTime() >= header.periodTo.getTime()) {
    return { ok: false, message: 'periodFrom must be before periodTo' };
  }
  const seen = new Set<string>();
  let creditTotalIrr = 0n;
  let debitTotalIrr = 0n;
  for (const [i, l] of lines.entries()) {
    const at = `Statement line ${i + 2}`;
    if (l.companyIban !== header.companyIban) return { ok: false, message: `${at}: company_iban is not this statement's account` };
    const t = l.occurredAt.getTime();
    if (t < header.periodFrom.getTime() || t >= header.periodTo.getTime()) return { ok: false, message: `${at}: occurred_at is outside the statement period` };
    if (seen.has(l.trackingNumber)) return { ok: false, message: `${at}: tracking number ${l.trackingNumber} appears twice` };
    seen.add(l.trackingNumber);
    if (l.amountIrr <= 0n) return { ok: false, message: `${at}: amount must be positive` };
    if (l.direction === 'CREDIT') creditTotalIrr += l.amountIrr;
    else debitTotalIrr += l.amountIrr;
  }
  if (header.openingBalanceIrr + creditTotalIrr - debitTotalIrr !== header.closingBalanceIrr) {
    return {
      ok: false,
      message: `Opening ${header.openingBalanceIrr} + credits ${creditTotalIrr} − debits ${debitTotalIrr} does not equal closing ${header.closingBalanceIrr}`,
    };
  }
  return { ok: true, totals: { creditTotalIrr, debitTotalIrr } };
}
