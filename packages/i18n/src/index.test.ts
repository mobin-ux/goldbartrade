import './admin.js';
import { describe, expect, it } from 'vitest';
import {
  bankNameFa,
  cardBankCode,
  fillMessage,
  formatFeePercent,
  formatDateTimeLine,
  formatDayLabel,
  formatGramsFromMg,
  formatMaskedAccount,
  parseTehranJalali,
  formatPpmPercent,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  normaliseDigits,
  t,
  tDynamic,
  tomanInWords,
  toPersianDigits,
} from './index.js';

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

describe('transactions display helpers', () => {
  it('names the bank from a masked card or an IBAN bank code', () => {
    expect(cardBankCode('6104-33**-****-4218')).toBe('012');
    expect(bankNameFa(cardBankCode('6104-33**-****-4218'))).toBe('بانک ملت');
    expect(bankNameFa('056')).toBe('بانک سامان');
    expect(bankNameFa('999')).toBeNull();
    expect(cardBankCode('1234-56**-****-0000')).toBeNull();
  });

  it('groups a server mask as the boards do, revealing nothing more', () => {
    expect(formatMaskedAccount('6104-33**-****-4218')).toBe('۶۱۰۴ ۳۳•• •••• ۴۲۱۸');
    expect(formatMaskedAccount('IR56-****-****-9031')).toBe('IR۵۶ •••• •••• ۹۰۳۱');
  });

  it('labels Tehran days: today, yesterday, else the Jalali day', () => {
    const now = new Date('2026-11-15T16:30:00Z'); // 24 Aban 1405, 20:00 Tehran
    expect(formatDayLabel(new Date('2026-11-15T05:00:00Z'), now)).toBe('امروز');
    expect(formatDayLabel(new Date('2026-11-14T08:12:00Z'), now)).toBe('دیروز');
    expect(formatDayLabel(new Date('2026-11-13T06:42:00Z'), now)).toBe('۲۲ آبان');
    expect(formatDayLabel(new Date('2025-11-13T06:42:00Z'), now)).toBe('۲۲ آبان ۱۴۰۴');
    expect(formatDateTimeLine(new Date('2026-11-15T16:29:00Z'))).toBe('۲۴ آبان ۱۴۰۵، ۱۹:۵۹');
  });
});

describe('Tehran wall clock', () => {
  it('formats in Asia/Tehran whatever the device zone', () => {
    // 23:00 UTC is 02:30 the next day in Tehran.
    expect(formatTehranJalali(new Date('2026-11-14T23:00:00Z'), 'yyyy/MM/dd HH:mm')).toBe('۱۴۰۵/۰۸/۲۴ ۰۲:۳۰');
  });
});

describe('order form text', () => {
  it('formats a fee rate without trailing zeros', () => {
    expect(formatFeePercent(5000n)).toBe('۰٫۵٪');
    expect(formatFeePercent('10000')).toBe('۱٪');
    expect(formatFeePercent(12_500n)).toBe('۱٫۲۵٪');
    expect(formatFeePercent(0n)).toBe('۰٪');
  });

  it('writes a Toman amount in grouped words', () => {
    expect(tomanInWords(10_000_000n)).toBe('۱۰ میلیون تومان');
    expect(tomanInWords(286_405_800n)).toBe('۲۸۶ میلیون و ۴۰۵ هزار و ۸۰۰ تومان');
    expect(tomanInWords(1_500_000_000_000n)).toBe('۱ هزار میلیارد و ۵۰۰ میلیارد تومان');
    expect(tomanInWords(0n)).toBe('');
  });

  it('fills named placeholders and leaves unknown ones', () => {
    expect(fillMessage('{a} و {b}', { a: '۱' })).toBe('۱ و {b}');
  });

  it('reads a Jalali Tehran time back to the instant', () => {
    expect(parseTehranJalali('۱۴۰۵/۰۸/۲۴  ۱۹:۳۵')?.toISOString()).toBe('2026-11-15T16:05:00.000Z');
    expect(parseTehranJalali('1405/8/24 9:05')?.toISOString()).toBe('2026-11-15T05:35:00.000Z');
    expect(parseTehranJalali('۱۴۰۵/۰۷/۳۱ ۱۰:۰۰')).toBeNull();
    expect(parseTehranJalali('۱۴۰۵/۰۸/۲۴ ۲۴:۰۰')).toBeNull();
    expect(parseTehranJalali('دیروز')).toBeNull();
  });
});
