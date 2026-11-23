import { z } from 'zod';

/**
 * Market calendar (brief §17 `market.trading_hours`, Phase 3 plan P3-12). Pure: the caller passes
 * the database clock (`now`) and the special days; nothing here reads the system clock.
 */

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface Session {
  /** Minutes after local midnight, inclusive. */
  openMin: number;
  /** Minutes after local midnight, exclusive. */
  closeMin: number;
  extraSpreadPpm: bigint | null;
  orderCapMg: bigint | null;
}

export interface TradingHours {
  timezone: string;
  weekly: Readonly<Record<Weekday, readonly Session[]>>;
  closedOnOfficialHolidays: boolean;
}

export interface SpecialDay {
  /** Local calendar day `yyyy-mm-dd`. */
  day: string;
  kind: 'HOLIDAY' | 'SPECIAL';
  /** `HH:MM` or `HH:MM:SS` (PostgreSQL `time`), both or neither. */
  openTime: string | null;
  closeTime: string | null;
  extraSpreadPpm: bigint | null;
  orderCapMg: bigint | null;
  messageFa: string | null;
}

export interface MarketHoursResult {
  open: boolean;
  closedReason: 'HOURS' | 'HOLIDAY' | null;
  session: Session | null;
  closesAt: Date | null;
  nextOpenAt: Date | null;
  messageFa: string | null;
}

export class TradingHoursFormatError extends Error {
  constructor(message: string) {
    super(`market.trading_hours: ${message}`);
    this.name = 'TradingHoursFormatError';
  }
}

const clock = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$|^24:00$/);
const safeNonNegative = z.number().int().nonnegative().refine(Number.isSafeInteger);
const sessionJson = z.object({
  open: clock,
  close: clock,
  extraSpreadPpm: safeNonNegative.optional(),
  orderCapMg: safeNonNegative.optional(),
});
const tradingHoursJson = z.object({
  timezone: z.string().min(1),
  weekly: z.object({
    sun: z.array(sessionJson).optional(),
    mon: z.array(sessionJson).optional(),
    tue: z.array(sessionJson).optional(),
    wed: z.array(sessionJson).optional(),
    thu: z.array(sessionJson).optional(),
    fri: z.array(sessionJson).optional(),
    sat: z.array(sessionJson).optional(),
  }),
  closedOnOfficialHolidays: z.boolean().optional(),
});

export function parseClock(value: string): number {
  const m = /^([0-9]{2}):([0-9]{2})/.exec(value);
  if (!m) {
    throw new TradingHoursFormatError(`invalid time ${value}`);
  }
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Validates the `market.trading_hours` JSON setting. Sessions must not cross midnight. */
export function parseTradingHours(json: unknown): TradingHours {
  const parsed = tradingHoursJson.safeParse(json);
  if (!parsed.success) {
    throw new TradingHoursFormatError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: parsed.data.timezone });
  } catch {
    throw new TradingHoursFormatError(`unknown timezone ${parsed.data.timezone}`);
  }
  const weekly = {} as Record<Weekday, Session[]>;
  for (const day of WEEKDAYS) {
    weekly[day] = (parsed.data.weekly[day] ?? [])
      .map((s) => {
        const openMin = parseClock(s.open);
        const closeMin = parseClock(s.close);
        if (openMin >= closeMin) {
          throw new TradingHoursFormatError(`${day} session ${s.open}-${s.close} must open before it closes`);
        }
        return {
          openMin,
          closeMin,
          extraSpreadPpm: s.extraSpreadPpm === undefined ? null : BigInt(s.extraSpreadPpm),
          orderCapMg: s.orderCapMg === undefined ? null : BigInt(s.orderCapMg),
        };
      })
      .sort((a, b) => a.openMin - b.openMin);
  }
  return { timezone: parsed.data.timezone, weekly, closedOnOfficialHolidays: parsed.data.closedOnOfficialHolidays ?? false };
}

interface LocalParts {
  day: string;
  weekday: Weekday;
  minutes: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, f);
  }
  return f;
}

function wallClock(instant: Date, timezone: string): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const parts = Object.fromEntries(formatter(timezone).formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    y: Number(parts['year']),
    mo: Number(parts['month']),
    d: Number(parts['day']),
    h: Number(parts['hour']),
    mi: Number(parts['minute']),
    s: Number(parts['second']),
  };
}

function weekdayOf(day: string): Weekday {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function localParts(instant: Date, timezone: string): LocalParts {
  const w = wallClock(instant, timezone);
  const day = `${String(w.y).padStart(4, '0')}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
  return { day, weekday: weekdayOf(day), minutes: w.h * 60 + w.mi };
}

function offsetMs(instant: Date, timezone: string): number {
  const w = wallClock(instant, timezone);
  const asUtc = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant at which the local wall clock in `timezone` reads `day` + `minutes`. */
export function zonedInstant(day: string, minutes: number, timezone: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  const first = guess - offsetMs(new Date(guess), timezone);
  const second = guess - offsetMs(new Date(first), timezone);
  return new Date(second);
}

interface DaySchedule {
  sessions: readonly Session[];
  holiday: boolean;
  messageFa: string | null;
}

/** Sessions for one local day: a HOLIDAY closes it; a SPECIAL day replaces hours and/or extras. */
export function scheduleForDay(day: string, hours: TradingHours, specialByDay: ReadonlyMap<string, SpecialDay>): DaySchedule {
  const special = specialByDay.get(day);
  if (special?.kind === 'HOLIDAY') {
    return { sessions: [], holiday: true, messageFa: special.messageFa };
  }
  const base = hours.weekly[weekdayOf(day)];
  if (!special) {
    return { sessions: base, holiday: false, messageFa: null };
  }
  if (special.openTime !== null && special.closeTime !== null) {
    const openMin = parseClock(special.openTime);
    const closeMin = parseClock(special.closeTime);
    return {
      sessions: openMin < closeMin ? [{ openMin, closeMin, extraSpreadPpm: special.extraSpreadPpm, orderCapMg: special.orderCapMg }] : [],
      holiday: false,
      messageFa: special.messageFa,
    };
  }
  return {
    sessions: base.map((s) => ({
      ...s,
      extraSpreadPpm: special.extraSpreadPpm ?? s.extraSpreadPpm,
      orderCapMg: special.orderCapMg ?? s.orderCapMg,
    })),
    holiday: false,
    messageFa: special.messageFa,
  };
}

/** Whether the market calendar is open at `now` (kill switches are evaluated separately). */
export function evaluateMarketHours(
  now: Date,
  hours: TradingHours,
  specialDays: readonly SpecialDay[],
  lookaheadDays = 14,
): MarketHoursResult {
  const byDay = new Map(specialDays.map((s) => [s.day, s]));
  const today = localParts(now, hours.timezone);
  const schedule = scheduleForDay(today.day, hours, byDay);
  const session = schedule.sessions.find((s) => s.openMin <= today.minutes && today.minutes < s.closeMin) ?? null;
  if (session) {
    return {
      open: true,
      closedReason: null,
      session,
      closesAt: zonedInstant(today.day, session.closeMin, hours.timezone),
      nextOpenAt: null,
      messageFa: schedule.messageFa,
    };
  }
  let nextOpenAt: Date | null = null;
  for (let i = 0; i <= lookaheadDays && nextOpenAt === null; i += 1) {
    const day = addDays(today.day, i);
    const candidates = scheduleForDay(day, hours, byDay).sessions.filter((s) => i > 0 || s.openMin > today.minutes);
    const first = candidates[0];
    if (first) {
      nextOpenAt = zonedInstant(day, first.openMin, hours.timezone);
    }
  }
  return {
    open: false,
    closedReason: schedule.holiday ? 'HOLIDAY' : 'HOURS',
    session: null,
    closesAt: null,
    nextOpenAt,
    messageFa: schedule.messageFa,
  };
}

export function isOpenAt(now: Date, hours: TradingHours, specialDays: readonly SpecialDay[]): boolean {
  return evaluateMarketHours(now, hours, specialDays).open;
}

/** Calendar extras that apply at `now` (P3-12): extra spread and per-order cap, if any. */
export function sessionExtras(
  now: Date,
  hours: TradingHours,
  specialDays: readonly SpecialDay[],
): { extraSpreadPpm: bigint | null; orderCapMg: bigint | null } {
  const { session } = evaluateMarketHours(now, hours, specialDays);
  return { extraSpreadPpm: session?.extraSpreadPpm ?? null, orderCapMg: session?.orderCapMg ?? null };
}

/** Local days `[today, today + n]` for loading special days. */
export function lookaheadRange(now: Date, timezone: string, days = 14): { from: string; to: string } {
  const today = localParts(now, timezone).day;
  return { from: today, to: addDays(today, days) };
}
