import { describe, expect, it } from 'vitest';
import { toCsv } from './csv.js';
import { jalaliDayOfMonth, jalaliMonthStart, scheduledReports } from './report-schedule.js';

describe('report schedule (P5-32)', () => {
  it('reads Jalali days: Azar 1405 starts on 2026-11-22, Aban on 2026-10-23', () => {
    expect(jalaliDayOfMonth('2026-11-22')).toBe(1);
    expect(jalaliDayOfMonth('2026-11-24')).toBe(3);
    expect(jalaliMonthStart('2026-11-21')).toBe('2026-10-23');
  });

  it('makes the daily reports every night', () => {
    // Tuesday 3 Azar 1405
    expect(scheduledReports('2026-11-24')).toEqual([
      { kind: 'DAILY_TRADES', from: '2026-11-24', to: '2026-11-24' },
      { kind: 'DEPOSITS_WITHDRAWALS', from: '2026-11-24', to: '2026-11-24' },
      { kind: 'INVENTORY_COVERAGE', from: '2026-11-24', to: '2026-11-24' },
    ]);
  });

  it('adds staff activity on Fridays for the week from Saturday', () => {
    // Friday 29 Aban 1405
    expect(scheduledReports('2026-11-20').filter((r) => r.kind === 'STAFF_ACTIVITY')).toEqual([{ kind: 'STAFF_ACTIVITY', from: '2026-11-14', to: '2026-11-20' }]);
  });

  it('adds the month of fees on the last day of a Jalali month', () => {
    // Saturday 30 Aban 1405, the last day of Aban
    expect(scheduledReports('2026-11-21').filter((r) => r.kind === 'FEES')).toEqual([{ kind: 'FEES', from: '2026-10-23', to: '2026-11-21' }]);
    expect(scheduledReports('2026-11-20').some((r) => r.kind === 'FEES')).toBe(false);
  });

  it('writes CSV with a BOM, quoted cells and CRLF line ends', () => {
    expect(toCsv(['a', 'b'], [['1', 'x,y'], ['"q"', 'line\nbreak']])).toBe(`${String.fromCharCode(0xfeff)}a,b\r\n1,"x,y"\r\n"""q""","line\nbreak"\r\n`);
  });
});
