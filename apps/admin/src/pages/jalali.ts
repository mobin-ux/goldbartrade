import { formatTehranJalali, normaliseDigits } from '@sharghi/i18n';

/** Calendar dates (YYYY-MM-DD) in Tehran, and the Jalali boundaries the finance and report screens use. */

export const tehranToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const atNoon = (date: string): Date => new Date(`${date}T12:00:00+03:30`);
export const jalali = (date: string, pattern: string): string => formatTehranJalali(atNoon(date), pattern);
const jalaliNumber = (date: string, pattern: string): number => Number(normaliseDigits(jalali(date, pattern)));

/** The first day of the Jalali month that holds `date`. */
export function jalaliMonthStart(date: string): string {
  let d = date;
  for (let i = 0; i < 31 && jalaliNumber(d, 'd') !== 1; i += 1) d = addDays(d, -1);
  return d;
}

/** 1 Farvardin of the Jalali year that holds `date`. */
export function jalaliYearStart(date: string): string {
  let d = jalaliMonthStart(date);
  for (let i = 0; i < 12 && jalaliNumber(d, 'M') !== 1; i += 1) d = jalaliMonthStart(addDays(d, -1));
  return d;
}

/** The Saturday that starts the Iranian week holding `date`. */
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  return addDays(date, -((day + 1) % 7));
}
