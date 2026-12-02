import { describe, expect, it } from 'vitest';
import { matchStatementLine, statementDirectionOf, type MatchCandidate, type MatchLine } from './statement-matching.js';

const OPERATING = 'IR760170000000000000000002';
const OTHER = 'IR760170000000000000000009';

const line = (over: Partial<MatchLine> = {}): MatchLine => ({ companyIban: OPERATING, direction: 'DEBIT', amountIrr: 182_000_000n, ...over });
const expense = (over: Partial<MatchCandidate> = {}): MatchCandidate => ({
  kind: 'expense',
  id: 'e1',
  journalId: 'j1',
  accountIban: OPERATING,
  bankNetIrr: -182_000_000n,
  sideTaken: false,
  ...over,
});

describe('statement line matching (P5-20)', () => {
  it('maps the ledger side of a bank account to the statement direction', () => {
    expect(statementDirectionOf(5n)).toBe('CREDIT');
    expect(statementDirectionOf(-5n)).toBe('DEBIT');
    expect(() => statementDirectionOf(0n)).toThrow(RangeError);
  });

  it('matches the one movement with the same account, direction and amount', () => {
    expect(matchStatementLine(line(), [expense()])).toEqual({ matched: true, candidate: expense() });
  });

  it('accepts a movement that names no account, if its journal moved this ledger kind', () => {
    const payout = expense({ kind: 'withdrawal', accountIban: null });
    expect(matchStatementLine(line(), [payout])).toMatchObject({ matched: true });
  });

  it.each([
    ['no movement has the tracking number', [], 'NO_MOVEMENT'],
    ['the movement names another real account', [expense({ accountIban: OTHER })], 'OTHER_ACCOUNT'],
    ['the movement has no journal yet', [expense({ journalId: null, bankNetIrr: null })], 'NOT_POSTED'],
    ['the journal never touched this ledger bank account', [expense({ bankNetIrr: null })], 'OTHER_ACCOUNT'],
    ['money moved the other way', [expense({ bankNetIrr: 182_000_000n })], 'DIRECTION_MISMATCH'],
    ['the amount differs by one Rial', [expense({ bankNetIrr: -182_000_001n })], 'AMOUNT_MISMATCH'],
    ['two movements fit equally', [expense(), expense({ id: 'e2', journalId: 'j2' })], 'AMBIGUOUS'],
    ['another line already holds this journal side', [expense({ sideTaken: true })], 'ALREADY_MATCHED'],
  ] as const)('leaves the line unmatched when %s', (_name, candidates, reason) => {
    expect(matchStatementLine(line(), candidates)).toEqual({ matched: false, reason });
  });

  it('matches each side of a transfer between two company accounts separately', () => {
    const debitSide = expense({ kind: 'treasury_transfer', id: 't1', journalId: 'jt', accountIban: 'IR760170000000000000000001', bankNetIrr: -50n });
    const creditSide = expense({ kind: 'treasury_transfer', id: 't1', journalId: 'jt', accountIban: OPERATING, bankNetIrr: 50n });
    expect(matchStatementLine({ companyIban: 'IR760170000000000000000001', direction: 'DEBIT', amountIrr: 50n }, [debitSide])).toMatchObject({ matched: true });
    expect(matchStatementLine({ companyIban: OPERATING, direction: 'CREDIT', amountIrr: 50n }, [creditSide])).toMatchObject({ matched: true });
  });

  it('prefers the exact candidate when only one of several fits', () => {
    const wrongAmount = expense({ id: 'e2', journalId: 'j2', bankNetIrr: -1n });
    expect(matchStatementLine(line(), [wrongAmount, expense()])).toEqual({ matched: true, candidate: expense() });
  });

  it('refuses a non-positive line amount', () => {
    expect(() => matchStatementLine(line({ amountIrr: 0n }), [])).toThrow(RangeError);
  });
});
