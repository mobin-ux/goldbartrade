import type { BankFileMapping } from '@sharghi/contracts';
import { describe, expect, it } from 'vitest';
import { parseAmount, readBankCredits, suggestMapping } from './bank-file-mapping.js';

const NOW = new Date('2026-12-19T12:00:00Z');
const BASE: BankFileMapping = { firstRow: 1, dateColumn: 0, timeColumn: null, trackingColumn: 1, amountColumn: 2, directionColumn: null, payerColumn: null, currency: 'IRR' };
const read = (rows: string[][], m: Partial<BankFileMapping> = {}) => readBankCredits([['t', 't', 't', 't', 't'], ...rows], { ...BASE, ...m }, NOW);
const one = (row: string[], m: Partial<BankFileMapping> = {}) => {
  const r = read([row], m);
  if (!r.ok) throw new Error(`${r.problem}: ${r.text}`);
  return r.credits[0]!;
};

describe('parseAmount', () => {
  it.each([
    ['1250000', 1_250_000n],
    ['1,250,000', 1_250_000n],
    ['1٬250٬000 ریال', 1_250_000n],
    ['1,250,000.00', 1_250_000n],
    ['-500', -500n],
    ['500-', -500n],
    ['(500)', -500n],
    ['999999999999999999', 999_999_999_999_999_999n],
  ])('%s', (text, value) => expect(parseAmount(text)).toBe(value));

  it.each(['1,25', '12.5', '1,250,00', 'abc', '', '1.2E+9', '(500', '1 2 x', '1234567890123456789'])('refuses %j instead of guessing', (text) => expect(parseAmount(text)).toBeNull());
});

describe('readBankCredits', () => {
  it('reads Jalali and Gregorian dates as Tehran time', () => {
    expect(one(['1403/05/12 14:33', 'TRK-1', '1000']).occurredAt.toISOString()).toBe('2024-08-02T11:03:00.000Z');
    expect(one(['1403/5/2', 'TRK-1', '1000']).occurredAt.toISOString()).toBe('2024-07-22T20:30:00.000Z');
    expect(one(['14030512', 'TRK-1', '1000'], {}).occurredAt.toISOString()).toBe('2024-08-01T20:30:00.000Z');
    expect(one(['2024-08-02 14:33:05', 'TRK-1', '1000']).occurredAt.toISOString()).toBe('2024-08-02T11:03:05.000Z');
    expect(one(['14:33:05 1403/05/12', 'TRK-1', '1000']).occurredAt.toISOString()).toBe('2024-08-02T11:03:05.000Z');
  });

  it('leap days: 30 Esfand 1403 exists, 30 Esfand 1404 does not', () => {
    expect(one(['1403/12/30', 'TRK-1', '1000']).occurredAt.toISOString()).toBe('2025-03-19T20:30:00.000Z');
    expect(one(['1404/01/01', 'TRK-1', '1000']).occurredAt.toISOString()).toBe('2025-03-20T20:30:00.000Z');
    expect(read([['1404/12/30', 'TRK-1', '1000']])).toMatchObject({ ok: false, row: 2, problem: 'DATE' });
  });

  it('a time column, also when Excel dropped its first zero', () => {
    expect(one(['1403/05/12', 'TRK-1', '1000', '93305'], { timeColumn: 3 }).occurredAt.toISOString()).toBe('2024-08-02T06:03:05.000Z');
    expect(one(['1403/05/12', 'TRK-1', '1000', '9:33'], { timeColumn: 3 }).occurredAt.toISOString()).toBe('2024-08-02T06:03:00.000Z');
    expect(read([['1403/05/12', 'TRK-1', '1000', '99:99']], { timeColumn: 3 })).toMatchObject({ ok: false, problem: 'TIME' });
  });

  it('keeps credits only, and counts what it left out', () => {
    const r = read([
      ['1403/05/12', 'CREDIT-1', '1000'],
      ['1403/05/12', 'DEBIT-1', '0'],
      ['1403/05/12', 'DEBIT-2', '-500'],
      ['1403/05/12', 'DEBIT-3', ''],
      ['1403/05/12', '', '700'],
      ['جمع', '', '1700'],
    ]);
    expect(r).toMatchObject({ ok: true, skipped: { debits: 3, noTracking: 1, other: 1 } });
    expect(r.ok && r.credits.map((c) => [c.row, c.trackingNumber, c.amountIrr])).toEqual([[2, 'CREDIT-1', 1000n]]);
  });

  it('reads the direction in words and refuses one it does not know', () => {
    const m = { directionColumn: 3 };
    const r = read([['1403/05/12', 'AAAA', '10', 'واریز'], ['1403/05/12', 'BBBB', '20', 'برداشت'], ['1403/05/12', 'CCCC', '30', 'بستانکار']], m);
    expect(r.ok && r.credits.map((c) => c.trackingNumber)).toEqual(['AAAA', 'CCCC']);
    expect(read([['1403/05/12', 'AAAA', '10', 'کارمزد']], m)).toMatchObject({ ok: false, problem: 'DIRECTION' });
  });

  it('a wrong column stops the whole file with its row number', () => {
    expect(read([['1403/05/12', 'AAAA', '10'], ['1403/05/12', 'BBBB', 'واریز نقدی']])).toMatchObject({ ok: false, row: 3, problem: 'AMOUNT' });
    expect(read([['12/05/1403', 'AAAA', '10']])).toMatchObject({ ok: false, row: 2, problem: 'DATE' });
    expect(read([['1406/05/12', 'AAAA', '10']])).toMatchObject({ ok: false, problem: 'DATE_FUTURE' });
    expect(read([['', '', '']])).toMatchObject({ ok: false, problem: 'NO_CREDITS' });
  });

  it('Toman files become Rial; the payer is kept only when printed in full', () => {
    expect(one(['1403/05/12', 'AAAA', '1000', '6037-9912-3456-7890'], { currency: 'TOMAN', payerColumn: 3 })).toMatchObject({ amountIrr: 10_000n, payerRef: '6037991234567890' });
    expect(one(['1403/05/12', 'AAAA', '1000', 'از IR12 0120 0000 0000 0000 0000 01 علی'], { payerColumn: 3 }).payerRef).toBe('IR120120000000000000000001');
    expect(one(['1403/05/12', 'AAAA', '1000', '603799******7890'], { payerColumn: 3 }).payerRef).toBeNull();
  });
});

describe('suggestMapping', () => {
  it('finds the titles under a letterhead, with separate debit and credit columns', () => {
    const rows = [['بانک نمونه', '', '', '', '', '', ''], ['ردیف', 'تاریخ', 'ساعت', 'شماره سند', 'کد پیگیری', 'بدهکار', 'بستانکار', 'مانده', 'کارت مبدا'], ['1', '1403/05/12', '10:00', '55', 'TRK1', '0', '1000', '9', '']];
    expect(suggestMapping(rows)).toEqual({ firstRow: 2, dateColumn: 1, timeColumn: 2, trackingColumn: 4, amountColumn: 6, directionColumn: null, payerColumn: 8, currency: 'IRR' });
  });

  it('one amount column with the kind in words, in Toman', () => {
    expect(suggestMapping([['تاریخ تراکنش', 'نوع', 'مبلغ (تومان)', 'شماره ارجاع'], ['a', 'b', 'c', 'd']])).toMatchObject({ amountColumn: 2, directionColumn: 1, trackingColumn: 3, currency: 'TOMAN' });
    expect(suggestMapping([['تاریخ', 'مبلغ واریز', 'کد پیگیری', 'نام واریز کننده'], ['a', 'b', 'c', 'd']])).toMatchObject({ amountColumn: 1, payerColumn: 3 });
  });

  it('gives up instead of inventing columns', () => {
    expect(suggestMapping([['الف', 'ب', 'پ'], ['1', '2', '3']])).toBeNull();
  });
});
