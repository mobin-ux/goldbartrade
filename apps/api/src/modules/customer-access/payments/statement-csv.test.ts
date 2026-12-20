import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FakeBankStatementImportAdapter, STATEMENT_CSV_HEADER, STATEMENT_CSV_HEADER_V2 } from '../../platform/adapters/fakes.js';
import { StatementFormatError } from '../../platform/adapters/ports.js';

const fixture = readFileSync(new URL('./fixtures/bank-statement.sample.csv', import.meta.url), 'utf8');

describe('bank statement CSV (locked format P2-4)', () => {
  const parser = new FakeBankStatementImportAdapter();

  it('parses the fixture into integer-Rial lines', () => {
    const lines = parser.parse(fixture);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({
      trackingNumber: 'TRK-100001',
      direction: 'CREDIT',
      amountIrr: 15_000_000n,
      occurredAt: new Date('2026-11-21T08:30:00Z'),
      counterpartyRef: '6219861000000016',
      companyIban: 'IR760170000000000000000001',
    });
    expect(lines[1]!.occurredAt.toISOString()).toBe('2026-11-21T05:35:12.000Z');
    expect(lines[2]!.counterpartyRef?.startsWith('IR')).toBe(true);
  });

  it('accepts a BOM and CRLF line endings', () => {
    expect(parser.parse(`\uFEFF${fixture.replace(/\n/g, '\r\n')}`)).toHaveLength(3);
  });

  it.each([
    ['wrong header', 'tracking,amount\nA,1'],
    ['decimal amount', `${STATEMENT_CSV_HEADER}\nTRK-1,10.5,2026-11-21T08:30:00Z,6219861000000016,IR760170000000000000000001`],
    ['negative amount', `${STATEMENT_CSV_HEADER}\nTRK-1,-10,2026-11-21T08:30:00Z,6219861000000016,IR760170000000000000000001`],
    ['date without zone', `${STATEMENT_CSV_HEADER}\nTRK-1,10,2026-11-21 08:30,6219861000000016,IR760170000000000000000001`],
    ['bad counterparty', `${STATEMENT_CSV_HEADER}\nTRK-1,10,2026-11-21T08:30:00Z,1234,IR760170000000000000000001`],
    ['quoted field', `${STATEMENT_CSV_HEADER}\n"TRK-1",10,2026-11-21T08:30:00Z,6219861000000016,IR760170000000000000000001`],
    ['extra column', `${STATEMENT_CSV_HEADER}\nTRK-1,10,2026-11-21T08:30:00Z,6219861000000016,IR760170000000000000000001,x`],
  ])('refuses %s', (_name, csv) => {
    expect(() => parser.parse(csv)).toThrow(StatementFormatError);
  });

  it('parses v2 lines with a direction (P5-20)', () => {
    const lines = parser.parse(
      [
        STATEMENT_CSV_HEADER_V2,
        'OUT-0001,DEBIT,7000,2026-12-01T08:00:00Z,IR760170000000000000000002,IR760170000000000000000001',
        'IN-0001,CREDIT,9000,2026-12-01T09:00:00Z,6219861000000016,IR760170000000000000000001',
      ].join('\n'),
    );
    expect(lines.map((l) => [l.trackingNumber, l.direction, l.amountIrr])).toEqual([
      ['OUT-0001', 'DEBIT', 7000n],
      ['IN-0001', 'CREDIT', 9000n],
    ]);
  });

  it.each([
    ['unknown direction', `${STATEMENT_CSV_HEADER_V2}\nOUT-0001,OUT,7000,2026-12-01T08:00:00Z,6219861000000016,IR760170000000000000000001`],
    ['v1 width under the v2 header', `${STATEMENT_CSV_HEADER_V2}\nOUT-0001,7000,2026-12-01T08:00:00Z,6219861000000016,IR760170000000000000000001`],
  ])('refuses v2 %s', (_name, csv) => {
    expect(() => parser.parse(csv)).toThrow(StatementFormatError);
  });

  it('can inject a failure for tests', () => {
    parser.failNext = new Error('boom');
    expect(() => parser.parse(fixture)).toThrow('boom');
    expect(parser.parse(fixture)).toHaveLength(3);
  });
});
