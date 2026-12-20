import type { BankFileMapping, BankFileRowProblem } from '@sharghi/contracts';
import { tomanToRial } from '@sharghi/money';

/** A credit read from the bank's own file. The payer is known only when the bank prints it in full. */
export interface BankFileCredit {
  /** Row in the file, counted from 1 as a person sees it. */
  row: number;
  trackingNumber: string;
  amountIrr: bigint;
  occurredAt: Date;
  payerRef: string | null;
}

export interface BankFileSkipped {
  debits: number;
  noTracking: number;
  other: number;
}

export type BankFileReading =
  | { ok: true; credits: BankFileCredit[]; skipped: BankFileSkipped }
  | { ok: false; row: number; problem: BankFileRowProblem; text: string };

const TRACKING_RE = /^[A-Za-z0-9-]{4,64}$/;
const TEHRAN_OFFSET_MS = 3.5 * 3_600_000; // no daylight saving since 2022
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Amounts: exact integers only
// ---------------------------------------------------------------------------

/** "۱٬۲۵۰٬۰۰۰ ریال" → 1250000n; null when the text is not a whole amount. */
export function parseAmount(text: string): bigint | null {
  const bare = text.replace(/\s|ریال|تومان/g, '');
  const m = /^(\()?([-+]?)(\d{1,3}(?:[,٬،]\d{3})+|\d{1,18})(?:[./٫]0{1,4})?([-+]?)(\))?$/.exec(bare);
  if (!m || (m[1] === '(') !== (m[5] === ')')) return null;
  const digits = m[3]!.replace(/\D/g, '');
  if (digits.length > 18) return null;
  const negative = m[1] === '(' || m[2] === '-' || m[4] === '-';
  return negative ? -BigInt(digits) : BigInt(digits);
}

// ---------------------------------------------------------------------------
// Dates: year first, Jalali (13xx / 14xx) or Gregorian (19xx / 20xx)
// ---------------------------------------------------------------------------
const persian = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });

/** UTC midnight of a Jalali date, or null when there is no such day. */
function jalaliDay(year: number, month: number, day: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const guess = Date.UTC(year + 621, 2, 21) + ((month <= 6 ? 31 * (month - 1) : 186 + 30 * (month - 7)) + day - 1) * DAY_MS;
  for (const delta of [0, -1, 1, -2, 2]) {
    const at = guess + delta * DAY_MS;
    const parts = Object.fromEntries(persian.formatToParts(at).map((p) => [p.type, Number.parseInt(p.value, 10)]));
    if (parts['year'] === year && parts['month'] === month && parts['day'] === day) return at;
  }
  return null;
}

function gregorianDay(year: number, month: number, day: number): number | null {
  const at = Date.UTC(year, month - 1, day);
  const d = new Date(at);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? at : null;
}

/** The day part (UTC midnight) and whatever text is left around it. */
function parseDay(text: string): { day: number; rest: string } | null {
  const m = /(?<!\d)(1[34]\d{2}|19\d{2}|20\d{2})(?:([/.-])(\d{1,2})\2(\d{1,2})|(\d{2})(\d{2}))(?!\d)/.exec(text);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[3] ?? m[5]);
  const date = Number(m[4] ?? m[6]);
  const day = year < 1500 ? jalaliDay(year, month, date) : gregorianDay(year, month, date);
  return day === null ? null : { day, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` };
}

/** "14:33", "14:33:05", "143305" or "93305" (Excel drops the first zero) → milliseconds in the day. */
function parseTime(text: string): number | null {
  const clock = /(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/.exec(text);
  const bare = /^\d{3,6}$/.test(text.trim()) ? text.trim().padStart(text.trim().length <= 4 ? 4 : 6, '0') : null;
  const [h, min, s] = clock ? [clock[1], clock[2], clock[3] ?? '0'] : bare ? [bare.slice(0, 2), bare.slice(2, 4), bare.slice(4, 6) || '0'] : [];
  if (h === undefined || Number(h) > 23 || Number(min) > 59 || Number(s) > 59) return null;
  return (Number(h) * 3600 + Number(min) * 60 + Number(s)) * 1000;
}

const IN_WORDS = /واریز|بستانکار|^بس$|credit|deposit|^cr?$|^\+$/i;
const OUT_WORDS = /برداشت|بدهکار|^بد$|debit|withdraw|^dr?$|^-$/i;

/** A full card number or IBAN inside the payer cell; masked or partial numbers are ignored. */
function payerRef(text: string): string | null {
  const bare = text.replace(/[\s-]/g, '').toUpperCase();
  return /IR\d{24}(?!\d)/.exec(bare)?.[0] ?? /(?<!\d)\d{16}(?!\d)/.exec(bare)?.[0] ?? null;
}

/**
 * The credits of a bank file, read with a mapping. Rows without an amount are titles or blanks. A
 * row that has an amount but a date or figure nobody can read stops the reading with its row
 * number: a wrong column must be seen, not half imported.
 */
export function readBankCredits(rows: readonly (readonly string[])[], m: BankFileMapping, now: Date): BankFileReading {
  const credits: BankFileCredit[] = [];
  const skipped: BankFileSkipped = { debits: 0, noTracking: 0, other: 0 };
  for (let i = m.firstRow; i < rows.length; i += 1) {
    const row = rows[i]!;
    const at = (column: number | null): string => (column === null ? '' : (row[column] ?? ''));
    const problem = (kind: BankFileRowProblem, text: string): BankFileReading => ({ ok: false, row: i + 1, problem: kind, text: text.slice(0, 80) });

    const dateText = at(m.dateColumn);
    const amountText = at(m.amountColumn);
    // a totals line ("جمع") has figures but no date; a blank credit cell is a debit row
    if (!/\d/.test(dateText)) {
      skipped.other += 1;
      continue;
    }
    if (amountText === '' || amountText === '-') {
      skipped.debits += 1;
      continue;
    }
    const amount = parseAmount(amountText);
    if (amount === null) return problem('AMOUNT', amountText);
    const direction = at(m.directionColumn);
    if (m.directionColumn !== null && IN_WORDS.test(direction) === OUT_WORDS.test(direction)) return problem('DIRECTION', direction);
    if (amount <= 0n || (m.directionColumn !== null && OUT_WORDS.test(direction))) {
      skipped.debits += 1;
      continue;
    }
    const day = parseDay(dateText);
    if (!day) return problem('DATE', dateText);
    const timeText = m.timeColumn === null ? day.rest : at(m.timeColumn);
    const time = /\d/.test(timeText) ? parseTime(timeText) : 0;
    if (time === null) return problem('TIME', timeText);
    const occurredAt = new Date(day.day + time - TEHRAN_OFFSET_MS);
    if (occurredAt.getTime() > now.getTime() + DAY_MS) return problem('DATE_FUTURE', dateText);

    const trackingNumber = at(m.trackingColumn).replace(/\s/g, '');
    if (!TRACKING_RE.test(trackingNumber)) {
      skipped.noTracking += 1;
      continue;
    }
    credits.push({ row: i + 1, trackingNumber, amountIrr: m.currency === 'TOMAN' ? tomanToRial(amount) : amount, occurredAt, payerRef: payerRef(at(m.payerColumn)) });
  }
  if (credits.length === 0) return { ok: false, row: m.firstRow + 1, problem: 'NO_CREDITS', text: '' };
  return { ok: true, credits, skipped };
}

// ---------------------------------------------------------------------------
// First guess at the columns, from their titles
// ---------------------------------------------------------------------------
const TITLES = {
  date: [/تاریخ/, /date/i],
  time: [/ساعت|زمان/, /time/i],
  tracking: [/پیگیری/, /ارجاع|مرجع/, /tracking|reference/i, /سند/, /شناسه|شماره تراکنش/, /document/i],
  credit: [/بستانکار/, /واریز(?!\s*کننده)/, /credit|deposit/i],
  debit: [/بدهکار|برداشت/, /debit|withdraw/i],
  amount: [/مبلغ/, /amount/i],
  direction: [/نوع|ماهیت|بدهکار ?\/ ?بستانکار/, /type|direction/i],
  payer: [/واریز ?کننده|کارت مبد|شبا|مبدا/, /payer|from|sender/i],
} as const;

/** The first title that fits, trying the most telling words first. */
function findTitle(titles: readonly string[], patterns: readonly RegExp[], taken: readonly (number | null)[] = []): number | null {
  for (const re of patterns) {
    const at = titles.findIndex((title, i) => !taken.includes(i) && re.test(title));
    if (at >= 0) return at;
  }
  return null;
}

/** Suggests a mapping; staff always see the result and can change every column. */
export function suggestMapping(rows: readonly (readonly string[])[]): BankFileMapping | null {
  for (let i = 0; i < Math.min(rows.length - 1, 40); i += 1) {
    const titles = rows[i]!;
    if (titles.filter((c) => c !== '').length < 3) continue;
    const date = findTitle(titles, TITLES.date);
    const tracking = findTitle(titles, TITLES.tracking, [date]);
    const both = findTitle(titles, [/بدهکار ?\/ ?بستانکار/]);
    const debit = findTitle(titles, TITLES.debit, [both]);
    const credit = findTitle(titles, TITLES.credit, [date, tracking, debit, both]);
    const single = findTitle(titles, TITLES.amount, [date, tracking, debit]);
    const twoColumns = credit !== null && (debit !== null || single === null);
    const amount = twoColumns ? credit : single;
    if (date === null || tracking === null || amount === null) continue;
    const time = findTitle(titles, TITLES.time, [date, tracking, amount]);
    const taken = [date, time, tracking, amount];
    return {
      firstRow: i + 1,
      dateColumn: date,
      timeColumn: time,
      trackingColumn: tracking,
      amountColumn: amount,
      directionColumn: twoColumns ? null : (both ?? findTitle(titles, TITLES.direction, taken)),
      payerColumn: findTitle(titles, TITLES.payer, taken),
      currency: titles.some((c) => /تومان|toman/i.test(c)) ? 'TOMAN' : 'IRR',
    };
  }
  return null;
}
