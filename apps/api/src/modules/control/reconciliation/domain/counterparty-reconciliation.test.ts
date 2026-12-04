import { describe, expect, it } from 'vitest';
import { counterpartyFindings, unattributedFindings } from './counterparty-reconciliation.js';

describe('counterparty statements against the ledger (P5-26)', () => {
  it('agrees, differs, or is missing', () => {
    expect(
      counterpartyFindings([
        { counterpartyId: 'a', unit: 'XAU750_MG', derivedNet: 65_000n, statedNet: 65_000n },
        { counterpartyId: 'b', unit: 'XAU750_MG', derivedNet: 65_000n, statedNet: 64_880n },
        { counterpartyId: 'c', unit: 'IRR', derivedNet: -10n, statedNet: null },
      ]),
    ).toEqual([
      { kind: 'COUNTERPARTY_DIFF', refKey: 'b:XAU750_MG', unit: 'XAU750_MG', amount: -120n },
      { kind: 'COUNTERPARTY_STATEMENT_MISSING', refKey: 'c:IRR', unit: 'IRR', amount: 0n },
    ]);
  });

  it('needs no statement for a settled counterparty, but checks one that was entered anyway', () => {
    expect(counterpartyFindings([{ counterpartyId: 'a', unit: 'IRR', derivedNet: 0n, statedNet: null }])).toEqual([]);
    expect(counterpartyFindings([{ counterpartyId: 'a', unit: 'IRR', derivedNet: 0n, statedNet: 5n }])).toEqual([
      { kind: 'COUNTERPARTY_DIFF', refKey: 'a:IRR', unit: 'IRR', amount: 5n },
    ]);
  });

  it('flags company counterparty balances no hedge trade explains', () => {
    expect(
      unattributedFindings([
        { unit: 'IRR', ledgerNet: 100n, attributedNet: 100n },
        { unit: 'XAU750_MG', ledgerNet: 7n, attributedNet: 0n },
      ]),
    ).toEqual([{ kind: 'COUNTERPARTY_DIFF', refKey: 'unattributed:XAU750_MG', unit: 'XAU750_MG', amount: 7n }]);
  });
});
