import type { ReportKind } from '@sharghi/contracts';

/** Calendar arithmetic on Tehran dates (YYYY-MM-DD); pure. */
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const persianDay = new Intl.DateTimeFormat('en-US-u-ca-persian', { timeZone: 'UTC', day: 'numeric' });

/** Day of the Jalali month (1–31) of a calendar date. */
export function jalaliDayOfMonth(date: string): number {
  return Number(persianDay.format(new Date(`${date}T12:00:00Z`)));
}

/** The first day of the Jalali month that holds `date`. */
export function jalaliMonthStart(date: string): string {
  let d = date;
  for (let i = 0; i < 31 && jalaliDayOfMonth(d) !== 1; i += 1) d = addDays(d, -1);
  return d;
}

/** 0 Sunday … 5 Friday, 6 Saturday. */
const weekday = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export interface ScheduledReport {
  kind: ReportKind;
  from: string;
  to: string;
}

/**
 * The reports the nightly job makes on Tehran day `today` (P5-15, P5-32): the day's trades,
 * deposits and withdrawals and the inventory snapshot every night; staff activity for the Iranian
 * week (Saturday to Friday) on Fridays; fees for the Jalali month on its last day.
 */
export function scheduledReports(today: string): ScheduledReport[] {
  const out: ScheduledReport[] = [
    { kind: 'DAILY_TRADES', from: today, to: today },
    { kind: 'DEPOSITS_WITHDRAWALS', from: today, to: today },
    { kind: 'INVENTORY_COVERAGE', from: today, to: today },
  ];
  if (weekday(today) === 5) out.push({ kind: 'STAFF_ACTIVITY', from: addDays(today, -6), to: today });
  if (jalaliDayOfMonth(addDays(today, 1)) === 1) out.push({ kind: 'FEES', from: jalaliMonthStart(today), to: today });
  return out;
}
