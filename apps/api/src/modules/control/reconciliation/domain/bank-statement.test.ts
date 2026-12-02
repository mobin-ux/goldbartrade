import { describe, expect, it } from 'vitest';
import { checkStatement, type StatementHeader, type StatementLineFacts } from './bank-statement.js';

const IBAN = 'IR760170000000000000000002';
const header: StatementHeader = {
  companyIban: IBAN,
  periodFrom: new Date('2026-12-01T00:00:00+03:30'),
  periodTo: new Date('2026-12-02T00:00:00+03:30'),
  openingBalanceIrr: 1_000n,
  closingBalanceIrr: 1_300n,
};
const line = (over: Partial<StatementLineFacts> = {}): StatementLineFacts => ({
  trackingNumber: 'TRK-0001',
  direction: 'CREDIT',
  amountIrr: 500n,
  occurredAt: new Date('2026-12-01T10:00:00+03:30'),
  companyIban: IBAN,
  ...over,
});
const lines = [line(), line({ trackingNumber: 'TRK-0002', direction: 'DEBIT', amountIrr: 200n })];

describe('bank statement consistency (P5-20)', () => {
  it('accepts a consistent statement and totals each direction', () => {
    expect(checkStatement(header, lines)).toEqual({ ok: true, totals: { creditTotalIrr: 500n, debitTotalIrr: 200n } });
  });

  it('accepts an empty statement whose balance did not move', () => {
    expect(checkStatement({ ...header, closingBalanceIrr: 1_000n }, [])).toMatchObject({ ok: true });
  });

  it.each([
    ['an empty period', { ...header, periodTo: header.periodFrom }, lines, 'periodFrom must be before periodTo'],
    ['balances that do not add up', { ...header, closingBalanceIrr: 1_301n }, lines, 'does not equal closing'],
    ['a line of another account', header, [line({ companyIban: 'IR760170000000000000000001' })], "line 2: company_iban is not this statement's account"],
    ['a line before the period', header, [line({ occurredAt: new Date('2026-11-30T23:59:59+03:30') })], 'line 2: occurred_at is outside'],
    ['a line at the period end (exclusive)', header, [line({ occurredAt: header.periodTo })], 'line 2: occurred_at is outside'],
    ['a tracking number twice', header, [line(), line({ direction: 'DEBIT' })], 'line 3: tracking number TRK-0001 appears twice'],
  ] as const)('refuses %s', (_name, h, ls, message) => {
    const res = checkStatement(h, ls);
    expect(res.ok).toBe(false);
    expect(res.ok ? '' : res.message).toContain(message);
  });
});
