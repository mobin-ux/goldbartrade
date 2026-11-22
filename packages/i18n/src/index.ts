import { format as formatJalali } from 'date-fns-jalali';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export type MessageKey = keyof typeof messages;

/** Seed catalog — screens copy strings in later phases from designs. */
export const messages = {
  'app.name': 'شرقی گلد',
  'nav.home': 'خانه',
  'nav.assets': 'دارایی‌ها',
  'nav.trade': 'معامله',
  'nav.transactions': 'تراکنش‌ها',
  'nav.account': 'حساب',
  'health.ok': 'سامانه در دسترس است',
  'health.down': 'ارتباط با سرور برقرار نشد',
  'admin.dashboard': 'داشبورد',
  'admin.desk': 'میز معاملات',
  'admin.orders': 'سفارش‌ها',
  'admin.pricing': 'قیمت‌گذاری',
  'admin.customers': 'مشتریان',
  'admin.settings': 'تنظیمات',
} as const;

export function t(key: MessageKey): string {
  return messages[key];
}

/** Normalise Persian / Arabic / Latin digits to Latin digits for validation. */
export function normaliseDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const p = PERSIAN_DIGITS.indexOf(ch);
    if (p >= 0) {
      out += String(p);
      continue;
    }
    const a = ARABIC_DIGITS.indexOf(ch);
    if (a >= 0) {
      out += String(a);
      continue;
    }
    out += ch;
  }
  return out;
}

export function toPersianDigits(input: string | number | bigint): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]!);
}

/** Format integer Toman with Persian digits and Persian thousands separator. */
export function formatToman(toman: bigint): string {
  const latin = toman.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return toPersianDigits(latin.replace(/,/g, '٬'));
}

/** Format milligrams as grams with three decimals (Persian). */
export function formatGramsFromMg(mg: bigint): string {
  const neg = mg < 0n;
  const abs = neg ? -mg : mg;
  const whole = abs / 1000n;
  const frac = (abs % 1000n).toString().padStart(3, '0');
  const body = `${whole.toString()}٫${frac}`;
  return toPersianDigits(neg ? `-${body}` : body);
}

export function formatTehranJalali(date: Date, pattern = 'yyyy/MM/dd HH:mm'): string {
  return toPersianDigits(formatJalali(date, pattern));
}
