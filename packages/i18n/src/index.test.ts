import { describe, expect, it } from 'vitest';
import { formatGramsFromMg, formatToman, normaliseDigits, t, toPersianDigits } from './index.js';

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
});
