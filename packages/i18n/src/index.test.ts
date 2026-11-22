import { describe, expect, it } from 'vitest';
import { formatGramsFromMg, formatToman, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from './index.js';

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

  it('formats Rial strings as whole Toman', () => {
    expect(formatTomanFromRial('15000005')).toBe(toPersianDigits('1٬500٬000'));
    expect(formatTomanFromRial(-50n)).toBe(`-${toPersianDigits('5')}`);
  });
});
