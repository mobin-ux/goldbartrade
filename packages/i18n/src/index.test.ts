import { describe, expect, it } from 'vitest';
import { formatGramsFromMg, formatPpmPercent, formatToman, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from './index.js';

describe('i18n', () => {
  it('normalises mixed digits', () => {
    expect(normaliseDigits('۰۹۱۲٣٤٥6')).toBe('09123456');
  });

  it('formats toman and grams', () => {
    expect(formatToman(1_967_440_000n)).toBe(toPersianDigits('1٬967٬440٬000'));
    expect(formatGramsFromMg(8000n)).toBe(toPersianDigits('8٫000'));
  });

  it('returns catalog strings', () => {
    expect(t('app.name')).toBe('شرقی گلد');
  });

  it('has a Persian reason for every deposit rejection code', () => {
    for (const code of ['CARD_OWNER_MISMATCH', 'NOT_IN_STATEMENT', 'DUPLICATE_TRACKING', 'AMOUNT_MISMATCH', 'UNREADABLE_IMAGE']) {
      expect(tDynamic(`depositReject.${code}`)).toMatch(/[\u0600-\u06FF]/);
    }
    expect(tDynamic('no.such.key')).toBe('no.such.key');
  });

  it('has Persian copy for every order reject reason and customer outcome', () => {
    for (const code of ['PRICE_MOVE', 'CAPACITY_OR_LIQUIDITY', 'ACCOUNT_RESTRICTION', 'SUSPECTED_FRAUD', 'OTHER']) {
      expect(tDynamic(`orderReject.${code}`)).toMatch(/[\u0600-\u06FF]/);
    }
    for (const code of ['PRICE_MOVE', 'CAPACITY', 'EXPIRED', 'OTHER']) {
      expect(tDynamic(`orderOutcome.${code}`)).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it('has Persian copy for every piece kind, status, filter and safe purpose', () => {
    for (const k of ['MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'HEDGE_IN_TRANSIT']) expect(tDynamic(`admin.treasury.kind.${k}`)).toMatch(/[\u0600-\u06FF]/);
    for (const s of ['IN_TRANSIT', 'FREE', 'RESERVED_DELIVERY', 'DELIVERED', 'CONVERTED']) expect(tDynamic(`admin.treasury.status.${s}`)).toMatch(/[\u0600-\u06FF]/);
    for (const f of ['ALL', 'MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'IN_TRANSIT']) expect(tDynamic(`admin.treasury.filter.${f}`)).toMatch(/[\u0600-\u06FF]/);
    for (const p of ['COUNT', 'INTAKE', 'OUTBOUND', 'INSPECT']) expect(tDynamic(`admin.treasury.purpose.${p}`)).toMatch(/[\u0600-\u06FF]/);
  });

  it('has Persian copy for every counterparty and hedge enum', () => {
    const fa = /[\u0600-\u06FF]/;
    for (const k of ['WHOLESALE', 'MELT_ASSAY', 'COIN']) expect(tDynamic(`admin.counterparties.type.${k}`)).toMatch(fa);
    for (const k of ['ACTIVE', 'LIMITED', 'SUSPENDED']) expect(tDynamic(`admin.counterparties.status.${k}`)).toMatch(fa);
    for (const k of ['PREPAY', 'DVP', 'PAY_AFTER_DELIVERY']) expect(tDynamic(`admin.counterparties.mode.${k}`)).toMatch(fa);
    for (const k of ['OPEN', 'SETTLED', 'DISCREPANCY', 'CANCELLED']) expect(tDynamic(`admin.hedge.state.${k}`)).toMatch(fa);
    for (const k of ['PENDING', 'PAID', 'RECEIVED', 'CANCELLED']) expect(tDynamic(`admin.hedge.cash.${k}`)).toMatch(fa);
    for (const k of ['PENDING_DELIVERY', 'DELIVERED', 'DISCREPANCY', 'DISCREPANCY_SETTLED', 'CANCELLED']) expect(tDynamic(`admin.hedge.gold.${k}`)).toMatch(fa);
    for (const k of ['BAND_REBALANCE', 'B2B_FILL', 'COIN_REBALANCE', 'OTHER']) expect(tDynamic(`admin.hedge.purpose.${k}`)).toMatch(fa);
    for (const k of ['BACK_TO_BACK', 'NET']) expect(tDynamic(`admin.hedge.policy.${k}`)).toMatch(fa);
  });

  it('formats ppm as a two-decimal percentage', () => {
    expect(formatPpmPercent('5000')).toBe(`${toPersianDigits('0٫50')}٪`);
    expect(formatPpmPercent(2000n)).toBe(`${toPersianDigits('0٫20')}٪`);
    expect(formatPpmPercent(1_500_000n)).toBe(`${toPersianDigits('150٫00')}٪`);
  });

  it('formats Rial strings as whole Toman', () => {
    expect(formatTomanFromRial('15000005')).toBe(toPersianDigits('1٬500٬000'));
    expect(formatTomanFromRial(-50n)).toBe(`-${toPersianDigits('5')}`);
  });
});
