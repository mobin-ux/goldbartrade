import { describe, expect, it } from 'vitest';
import {
  assertValidJournalLines,
  balanceDeltas,
  fingerprintLines,
  holdKindSupportsUnit,
  InvalidJournalError,
  UnbalancedJournalError,
  type JournalLine,
} from './ledger.domain.js';

const A = '00000000-0000-7000-8000-00000000000a';
const B = '00000000-0000-7000-8000-00000000000b';
const C = '00000000-0000-7000-8000-00000000000c';

const line = (accountId: string, side: 'debit' | 'credit', amount: bigint, unit: JournalLine['unit'] = 'IRR'): JournalLine => ({
  accountId,
  unit,
  side,
  amount,
});

describe('assertValidJournalLines', () => {
  it('accepts a balanced single-unit journal', () => {
    expect(() => assertValidJournalLines([line(A, 'debit', 10n), line(B, 'credit', 10n)])).not.toThrow();
  });

  it('accepts a multi-unit journal that balances per unit', () => {
    expect(() =>
      assertValidJournalLines([
        line(A, 'debit', 8000n, 'XAU750_MG'),
        line(B, 'credit', 8000n, 'XAU750_MG'),
        line(C, 'debit', 5n),
        line(A, 'credit', 5n),
      ]),
    ).not.toThrow();
  });

  it('rejects a journal that balances overall but not per unit', () => {
    expect(() =>
      assertValidJournalLines([line(A, 'debit', 10n, 'IRR'), line(B, 'credit', 10n, 'XAU750_MG')]),
    ).toThrow(UnbalancedJournalError);
  });

  it('rejects fewer than two lines, zero and negative amounts', () => {
    expect(() => assertValidJournalLines([line(A, 'debit', 1n)])).toThrow(InvalidJournalError);
    expect(() => assertValidJournalLines([line(A, 'debit', 0n), line(B, 'credit', 0n)])).toThrow(InvalidJournalError);
    expect(() => assertValidJournalLines([line(A, 'debit', -5n), line(B, 'credit', -5n)])).toThrow(InvalidJournalError);
  });
});

describe('balanceDeltas', () => {
  it('signs by the account normal side', () => {
    const deltas = balanceDeltas([line(A, 'debit', 7n), line(B, 'credit', 7n)], (id) =>
      id === A ? 'credit' : 'debit',
    );
    expect(deltas.get(A)).toBe(-7n); // credit-normal account debited
    expect(deltas.get(B)).toBe(-7n); // debit-normal account credited
  });
});

describe('fingerprintLines', () => {
  it('ignores line order', () => {
    const l1 = line(A, 'debit', 1n);
    const l2 = line(B, 'credit', 1n);
    expect(fingerprintLines([l1, l2])).toBe(fingerprintLines([l2, l1]));
  });
});

describe('holdKindSupportsUnit', () => {
  it('matches the brief §7 account layout', () => {
    expect(holdKindSupportsUnit('withdrawal', 'IRR')).toBe(true);
    expect(holdKindSupportsUnit('withdrawal', 'XAU750_MG')).toBe(false);
    expect(holdKindSupportsUnit('delivery', 'EMAMI_PC')).toBe(true);
    expect(holdKindSupportsUnit('delivery', 'IRR')).toBe(false);
    expect(holdKindSupportsUnit('order', 'IRR')).toBe(true);
  });
});
