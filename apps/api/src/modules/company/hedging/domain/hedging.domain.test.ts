import { describe, expect, it } from 'vitest';
import { computeScore, DEFAULT_SCORE_TUNABLES, metricsFromHistory } from '../../counterparties/domain/counterparty.js';
import { checkDelivery, goldLegLines, openJournalLines, tradeStateFromLegs, type AccountIdOf } from './hedge.js';
import { buildProposal, rankCandidates, suggestedPolicy, type ProposalCandidate } from './proposal.js';

const acc: AccountIdOf = (kind, unit) => `${kind}:${unit}`;
const net = (lines: { unit: string; side: string; amount: bigint }[], unit: string) =>
  lines.filter((l) => l.unit === unit).reduce((s, l) => s + (l.side === 'debit' ? l.amount : -l.amount), 0n);

/** Design fixture (AdminHedge proposal table), with fees and credit chosen to exercise every key. */
const FIXTURE: ProposalCandidate[] = [
  { counterpartyId: '00000000-0000-7000-8000-000000000003', name: 'کارگاه آبشده نیکان', type: 'MELT_ASSAY', status: 'ACTIVE', unit: 'XAU750_MG', score: 84, minLot: 5_000n, maxLot: 200_000n, feePpm: 0n, settlementDays: 1, creditHeadroomIrr: 15_000_000_000n, priceToman: 24_630_000n, availableQty: 50_000n },
  { counterpartyId: '00000000-0000-7000-8000-000000000001', name: 'زرگری امین', type: 'WHOLESALE', status: 'ACTIVE', unit: 'XAU750_MG', score: 96, minLot: 1_000n, maxLot: 50_000n, feePpm: 0n, settlementDays: 0, creditHeadroomIrr: 8_400_000_000n, priceToman: 24_668_000n, availableQty: 12_000n },
  { counterpartyId: '00000000-0000-7000-8000-000000000002', name: 'طلای بازار مرکزی', type: 'WHOLESALE', status: 'ACTIVE', unit: 'XAU750_MG', score: 91, minLot: 5_000n, maxLot: 100_000n, feePpm: 0n, settlementDays: 1, creditHeadroomIrr: 12_000_000_000n, priceToman: 24_655_000n, availableQty: 30_000n },
  { counterpartyId: '00000000-0000-7000-8000-000000000004', name: 'ریخته‌گری آریا', type: 'MELT_ASSAY', status: 'LIMITED', unit: 'XAU750_MG', score: 62, minLot: 20_000n, maxLot: 500_000n, feePpm: 0n, settlementDays: 3, creditHeadroomIrr: 1_000_000_000n, priceToman: 24_700_000n, availableQty: 100_000n },
  { counterpartyId: '00000000-0000-7000-8000-000000000005', name: 'صرافی طلای پارسه', type: 'COIN', status: 'ACTIVE', unit: 'EMAMI_PC', score: 88, minLot: 1n, maxLot: 20n, feePpm: 0n, settlementDays: 0, creditHeadroomIrr: 8_000_000_000n, priceToman: 25_190_000n, availableQty: 20n },
];

describe('proposal ranking (P4 slice 4)', () => {
  it('company SELL ranks the highest effective price first (design order), ineligible last', () => {
    const ranked = rankCandidates('SELL', 'XAU750_MG', FIXTURE);
    expect(ranked.map((r) => [r.rank, r.name, r.eligible, r.ineligibleReason])).toEqual([
      [1, 'زرگری امین', true, null],
      [2, 'طلای بازار مرکزی', true, null],
      [3, 'کارگاه آبشده نیکان', true, null],
      [4, 'صرافی طلای پارسه', false, 'WRONG_UNIT'],
      [5, 'ریخته‌گری آریا', false, 'NOT_ACTIVE'],
    ]);
  });

  it('is deterministic regardless of input order', () => {
    const a = rankCandidates('BUY', 'XAU750_MG', FIXTURE).map((r) => r.counterpartyId);
    const b = rankCandidates('BUY', 'XAU750_MG', [...FIXTURE].reverse()).map((r) => r.counterpartyId);
    expect(b).toEqual(a);
    expect(a[0]).toBe('00000000-0000-7000-8000-000000000003'); // BUY: cheapest first
  });

  it('fees change the effective price; ties fall to volume, settlement, credit, score, id', () => {
    const base = FIXTURE[1]!;
    const tie = (over: Partial<ProposalCandidate>): ProposalCandidate => ({ ...base, ...over });
    const feeHeavy = tie({ counterpartyId: '00000000-0000-7000-8000-00000000000a', priceToman: 24_600_000n, feePpm: 5_000n }); // 24,723,000 effective
    const plain = tie({ counterpartyId: '00000000-0000-7000-8000-00000000000b', priceToman: 24_700_000n });
    expect(rankCandidates('BUY', 'XAU750_MG', [feeHeavy, plain]).map((r) => r.counterpartyId)).toEqual([plain.counterpartyId, feeHeavy.counterpartyId]);

    const volume = tie({ counterpartyId: '00000000-0000-7000-8000-0000000000c1', availableQty: 20_000n });
    const sooner = tie({ counterpartyId: '00000000-0000-7000-8000-0000000000c2', settlementDays: 0 });
    const later = tie({ counterpartyId: '00000000-0000-7000-8000-0000000000c3', settlementDays: 2 });
    const credit = tie({ counterpartyId: '00000000-0000-7000-8000-0000000000c4', settlementDays: 2, creditHeadroomIrr: 9_000_000_000n });
    const score = tie({ counterpartyId: '00000000-0000-7000-8000-0000000000c5', settlementDays: 2, score: 99 });
    const id = tie({ counterpartyId: '00000000-0000-7000-8000-0000000000c0', settlementDays: 2 });
    expect(rankCandidates('BUY', 'XAU750_MG', [later, id, score, credit, sooner, volume]).map((r) => r.counterpartyId.slice(-2))).toEqual(['c1', 'c2', 'c4', 'c5', 'c0', 'c3']);
  });

  it('splits 20 g like the design: 12 g to the best, 8 g to the next', () => {
    const p = buildProposal('SELL', 'XAU750_MG', 20_000n, 50_000n, FIXTURE);
    expect(p.policy).toBe('NET');
    expect(p.lines.filter((l) => l.suggestedQty > 0n).map((l) => [l.name, l.suggestedQty])).toEqual([
      ['زرگری امین', 12_000n],
      ['طلای بازار مرکزی', 8_000n],
    ]);
    expect([p.suggestedQty, p.unfilledQty]).toEqual([20_000n, 0n]);
    // 12 g × 24,668,000 + 8 g × 24,655,000 Toman, in Rial
    expect(p.suggestedTotalIrr).toBe(12n * 246_680_000n + 8n * 246_550_000n);
  });

  it('respects min lot, credit headroom, and flags back-to-back above the threshold', () => {
    const p = buildProposal('BUY', 'XAU750_MG', 120_000n, 50_000n, FIXTURE);
    expect(p.policy).toBe('BACK_TO_BACK');
    const taken = Object.fromEntries(p.lines.map((l) => [l.name, l.suggestedQty]));
    expect(taken['کارگاه آبشده نیکان']).toBe(50_000n);
    expect(taken['طلای بازار مرکزی']).toBe(30_000n);
    expect(taken['زرگری امین']).toBe(12_000n);
    expect(p.unfilledQty).toBe(28_000n);
    const tight = buildProposal('BUY', 'XAU750_MG', 10_000n, 50_000n, [{ ...FIXTURE[2]!, creditHeadroomIrr: 1_000_000n }]);
    expect(tight.lines[0]).toMatchObject({ eligible: false, ineligibleReason: 'NO_CREDIT', suggestedQty: 0n });
    expect(suggestedPolicy('EMAMI_PC', 1_000_000n, 50_000n)).toBe('NET');
  });
});

describe('hedge journals and legs', () => {
  it('opening, gold and discrepancy lines balance per unit', () => {
    for (const side of ['BUY', 'SELL'] as const) {
      const open = openJournalLines(side, 'XAU750_MG', 25_000n, 6_160_000_000n, acc);
      expect([net(open, 'XAU750_MG'), net(open, 'IRR')]).toEqual([0n, 0n]);
      for (const actual of [24_880n, 25_000n, 25_040n]) {
        expect(net(goldLegLines(side, 'XAU750_MG', 25_000n, actual, acc), 'XAU750_MG')).toBe(0n);
      }
    }
    const short = goldLegLines('BUY', 'XAU750_MG', 25_000n, 24_880n, acc);
    expect(short).toContainEqual({ accountId: 'trading_position_xau:XAU750_MG', unit: 'XAU750_MG', side: 'debit', amount: 120n });
  });

  it('a trade settles only when the cash leg and gold leg are both done', () => {
    expect(tradeStateFromLegs('PENDING', 'DELIVERED')).toBe('OPEN');
    expect(tradeStateFromLegs('PAID', 'PENDING_DELIVERY')).toBe('OPEN');
    expect(tradeStateFromLegs('PAID', 'DELIVERED')).toBe('SETTLED');
    expect(tradeStateFromLegs('RECEIVED', 'DISCREPANCY')).toBe('DISCREPANCY');
    expect(checkDelivery(25_000n, 24_988n, 12n)).toEqual({ discrepancy: -12n, withinTolerance: true });
    expect(checkDelivery(25_000n, 24_880n, 12n)).toEqual({ discrepancy: -120n, withinTolerance: false });
  });
});

describe('counterparty score (P4-12)', () => {
  it('weights fill 50%, delay 30%, assay 20% into 0–100', () => {
    expect(computeScore({ fillRatePpm: 1_000_000, avgDelayHours: 0, assayDiffRatePpm: 0, trades: 0 })).toBe(100);
    expect(computeScore({ fillRatePpm: 0, avgDelayHours: 72, assayDiffRatePpm: 100_000, trades: 5 })).toBe(0);
    // 0.98×0.5 + (1 − 10/72)×0.3 + (1 − 0.12)×0.2 = 0.49 + 0.2583 + 0.176 = 0.9243
    expect(computeScore({ fillRatePpm: 980_000, avgDelayHours: 10, assayDiffRatePpm: 12_000, trades: 50 }, DEFAULT_SCORE_TUNABLES)).toBe(92);
    expect(computeScore({ fillRatePpm: 1_000_000, avgDelayHours: 0, assayDiffRatePpm: 0, trades: 0 }, { ...DEFAULT_SCORE_TUNABLES, fillWeightPpm: 0, delayWeightPpm: 0, assayWeightPpm: 0 })).toBe(0);
  });

  it('derives metrics from terminal trades only', () => {
    expect(metricsFromHistory({ filled: 0, cancelled: 0, delivered: 0, lateHoursTotal: 0, discrepancies: 0 })).toBeNull();
    expect(metricsFromHistory({ filled: 3, cancelled: 1, delivered: 3, lateHoursTotal: 30, discrepancies: 1 })).toEqual({
      fillRatePpm: 750_000,
      avgDelayHours: 10,
      assayDiffRatePpm: 333_333,
      trades: 4,
    });
  });
});
