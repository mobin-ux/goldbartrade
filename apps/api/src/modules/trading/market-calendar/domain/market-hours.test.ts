import { describe, expect, it } from 'vitest';
import {
  evaluateMarketHours,
  isOpenAt,
  parseTradingHours,
  sessionExtras,
  TradingHoursFormatError,
  zonedInstant,
  type SpecialDay,
} from './market-hours.js';

/** Seed value of `market.trading_hours` (003_pricing.sql). */
const SEED = {
  timezone: 'Asia/Tehran',
  weekly: {
    sat: [{ open: '09:00', close: '22:00' }],
    sun: [{ open: '09:00', close: '22:00' }],
    mon: [{ open: '09:00', close: '22:00' }],
    tue: [{ open: '09:00', close: '22:00' }],
    wed: [{ open: '09:00', close: '22:00' }],
    thu: [{ open: '09:00', close: '18:00' }],
    fri: [{ open: '10:00', close: '14:00', extraSpreadPpm: 2000, orderCapMg: 50000 }],
  },
  closedOnOfficialHolidays: true,
};
const hours = parseTradingHours(SEED);

/** Tehran is UTC+03:30 all year (no DST since 2022). */
const tehran = (isoLocal: string): Date => new Date(`${isoLocal}+03:30`);

function special(day: string, over: Partial<SpecialDay> = {}): SpecialDay {
  return { day, kind: 'SPECIAL', openTime: null, closeTime: null, extraSpreadPpm: null, orderCapMg: null, messageFa: null, ...over };
}

describe('market hours (Asia/Tehran)', () => {
  it('converts Tehran wall-clock times to instants', () => {
    expect(zonedInstant('2026-11-23', 9 * 60, 'Asia/Tehran').toISOString()).toBe('2026-11-23T05:30:00.000Z');
  });

  it('is open inside a weekday session and reports the close', () => {
    const r = evaluateMarketHours(tehran('2026-11-23T10:00:00'), hours, []); // Monday
    expect(r.open).toBe(true);
    expect(r.closesAt?.toISOString()).toBe(tehran('2026-11-23T22:00:00').toISOString());
    expect(r.session?.extraSpreadPpm).toBeNull();
  });

  it('treats open as inclusive and close as exclusive', () => {
    expect(isOpenAt(tehran('2026-11-23T09:00:00'), hours, [])).toBe(true);
    expect(isOpenAt(tehran('2026-11-23T08:59:59'), hours, [])).toBe(false);
    expect(isOpenAt(tehran('2026-11-23T22:00:00'), hours, [])).toBe(false);
  });

  it('is closed at night and points at the next morning', () => {
    const r = evaluateMarketHours(tehran('2026-11-23T23:00:00'), hours, []);
    expect(r).toMatchObject({ open: false, closedReason: 'HOURS', closesAt: null });
    expect(r.nextOpenAt?.toISOString()).toBe(tehran('2026-11-24T09:00:00').toISOString());
  });

  it('applies the Friday window with its extra spread and order cap', () => {
    const fri = tehran('2026-11-27T11:00:00');
    expect(isOpenAt(fri, hours, [])).toBe(true);
    expect(sessionExtras(fri, hours, [])).toEqual({ extraSpreadPpm: 2000n, orderCapMg: 50000n });
    const thuEvening = evaluateMarketHours(tehran('2026-11-26T19:00:00'), hours, []);
    expect(thuEvening.open).toBe(false);
    expect(thuEvening.nextOpenAt?.toISOString()).toBe(tehran('2026-11-27T10:00:00').toISOString());
    expect(sessionExtras(tehran('2026-11-27T15:00:00'), hours, [])).toEqual({ extraSpreadPpm: null, orderCapMg: null });
  });

  it('closes on a HOLIDAY special day and skips it when looking ahead', () => {
    const holiday = special('2026-11-24', { kind: 'HOLIDAY', messageFa: 'تعطیل رسمی' });
    const during = evaluateMarketHours(tehran('2026-11-24T10:00:00'), hours, [holiday]);
    expect(during).toMatchObject({ open: false, closedReason: 'HOLIDAY', messageFa: 'تعطیل رسمی' });
    const before = evaluateMarketHours(tehran('2026-11-23T23:00:00'), hours, [holiday]);
    expect(before.nextOpenAt?.toISOString()).toBe(tehran('2026-11-25T09:00:00').toISOString());
  });

  it('replaces the hours on a SPECIAL day with short hours and a cap', () => {
    const short = special('2026-11-26', { openTime: '09:00:00', closeTime: '14:00:00', orderCapMg: 100000n });
    expect(isOpenAt(tehran('2026-11-26T13:59:00'), hours, [short])).toBe(true);
    expect(isOpenAt(tehran('2026-11-26T14:00:00'), hours, [short])).toBe(false);
    expect(sessionExtras(tehran('2026-11-26T10:00:00'), hours, [short]).orderCapMg).toBe(100000n);
  });

  it('keeps the weekly hours on a SPECIAL day without times but overrides its extras', () => {
    const extra = special('2026-11-23', { extraSpreadPpm: 3000n });
    expect(sessionExtras(tehran('2026-11-23T10:00:00'), hours, [extra])).toEqual({ extraSpreadPpm: 3000n, orderCapMg: null });
  });

  it('has no next opening when every looked-ahead day is closed', () => {
    const closed = parseTradingHours({ timezone: 'Asia/Tehran', weekly: {} });
    expect(evaluateMarketHours(tehran('2026-11-23T10:00:00'), closed, []).nextOpenAt).toBeNull();
  });

  it('rejects malformed settings', () => {
    expect(() => parseTradingHours({ timezone: 'Asia/Tehran', weekly: { mon: [{ open: '22:00', close: '09:00' }] } })).toThrow(TradingHoursFormatError);
    expect(() => parseTradingHours({ timezone: 'Mars/Olympus', weekly: {} })).toThrow(TradingHoursFormatError);
    expect(() => parseTradingHours({ timezone: 'Asia/Tehran', weekly: { fri: [{ open: '10:00', close: '14:00', extraSpreadPpm: '2000' }] } })).toThrow(
      TradingHoursFormatError,
    );
  });
});
