import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  INSTRUMENT_CODES,
  TRADE_SIDES,
  type MarketStatus,
  type SetKillSwitch,
  type SpecialDayUpsert,
  type SpecialDayView,
  type StaffMarketView,
  type TradingHoursView,
  WEEKDAY_CODES,
} from '@sharghi/contracts';
import { sql } from 'kysely';
import { fail, type RequestMeta, type ServiceResult } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode, TradeSide } from '../../../../db/types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import {
  evaluateMarketHours,
  lookaheadRange,
  parseTradingHours,
  type MarketHoursResult,
  type SpecialDay,
  type TradingHours,
} from '../domain/market-hours.js';

export interface KillSwitch {
  id: string;
  scope: 'GLOBAL' | 'INSTRUMENT_SIDE';
  instrument: InstrumentCode | null;
  side: TradeSide | null;
  reason: string | null;
  setBy: string;
  setAt: Date;
}

interface SpecialDayRecord extends SpecialDay {
  id: string;
}

const NO_META: RequestMeta = { ip: null, userAgent: null };

const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function tradingHoursView(h: TradingHours): TradingHoursView {
  return {
    timezone: h.timezone,
    weekly: WEEKDAY_CODES.map((day) => ({
      day,
      sessions: h.weekly[day].map((s) => ({
        open: hhmm(s.openMin),
        close: hhmm(s.closeMin),
        extraSpreadPpm: s.extraSpreadPpm === null ? null : s.extraSpreadPpm.toString(),
        orderCapMg: s.orderCapMg === null ? null : s.orderCapMg.toString(),
      })),
    })),
    closedOnOfficialHolidays: h.closedOnOfficialHolidays,
  };
}

function specialDayView(d: SpecialDayRecord): SpecialDayView {
  return {
    id: d.id,
    day: d.day,
    kind: d.kind,
    openTime: d.openTime ? d.openTime.slice(0, 5) : null,
    closeTime: d.closeTime ? d.closeTime.slice(0, 5) : null,
    extraSpreadPpm: d.extraSpreadPpm === null ? null : d.extraSpreadPpm.toString(),
    orderCapMg: d.orderCapMg === null ? null : d.orderCapMg.toString(),
    messageFa: d.messageFa,
  };
}

/**
 * Market calendar + kill switches. Gates quote issuance and order submit (later slices);
 * orders already at the desk keep going when a side is killed (brief §2, AdminMarket copy).
 */
@Injectable()
export class MarketService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dbNow(db: Db): Promise<Date> {
    const { rows } = await sql<{ now: Date }>`SELECT now() AS now`.execute(db);
    return rows[0]!.now;
  }

  async evaluateHours(trx?: Db): Promise<{ now: Date; hours: MarketHoursResult; tradingHours: TradingHours }> {
    const db = trx ?? this.db;
    const [now, raw] = await Promise.all([this.dbNow(db), this.settings.getJson('market.trading_hours', db)]);
    const tradingHours = parseTradingHours(raw);
    const range = lookaheadRange(now, tradingHours.timezone);
    const specialDays = await this.listSpecialDays(range, db);
    return { now, hours: evaluateMarketHours(now, tradingHours, specialDays), tradingHours };
  }

  async getStatus(trx?: Db): Promise<MarketStatus> {
    const db = trx ?? this.db;
    const [{ now, hours }, kills, closedMessage] = await Promise.all([
      this.evaluateHours(db),
      this.activeKills(db),
      this.settings.getJson<string>('market.closed_message_fa', db),
    ]);
    const globalKill = kills.some((k) => k.scope === 'GLOBAL');
    const open = hours.open && !globalKill;
    const disabledSides = globalKill
      ? INSTRUMENT_CODES.flatMap((instrument) => TRADE_SIDES.map((side) => ({ instrument, side })))
      : kills.filter((k) => k.instrument !== null && k.side !== null).map((k) => ({ instrument: k.instrument!, side: k.side! }));
    return {
      open,
      closedReason: globalKill ? 'GLOBAL_KILL' : hours.closedReason,
      closesAt: open && hours.closesAt ? hours.closesAt.toISOString() : null,
      nextOpenAt: !open && !globalKill && hours.nextOpenAt ? hours.nextOpenAt.toISOString() : null,
      messageFa: open ? hours.messageFa : (hours.messageFa ?? closedMessage),
      extraSpreadPpm: open && hours.session?.extraSpreadPpm != null ? hours.session.extraSpreadPpm.toString() : null,
      orderCapMg: open && hours.session?.orderCapMg != null ? hours.session.orderCapMg.toString() : null,
      disabledSides,
      now: now.toISOString(),
    };
  }

  /** For quotes / order submit: market open and this side not killed. */
  async checkTradable(trx: Db, instrument: InstrumentCode, side: TradeSide): Promise<ServiceResult<MarketStatus>> {
    const status = await this.getStatus(trx);
    if (!status.open) {
      return fail(409, ErrorCode.MARKET_CLOSED, status.messageFa ?? 'Market is closed');
    }
    if (status.disabledSides.some((d) => d.instrument === instrument && d.side === side)) {
      return fail(409, ErrorCode.SIDE_DISABLED, `${side} ${instrument} is temporarily disabled`);
    }
    return { ok: true, value: status };
  }

  async activeKills(trx?: Db): Promise<KillSwitch[]> {
    const rows = await (trx ?? this.db)
      .selectFrom('market_kill_switches')
      .select(['id', 'scope', 'instrument_code', 'side', 'reason', 'set_by', 'set_at'])
      .where('enabled', '=', true)
      .orderBy('set_at', 'asc')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      scope: r.scope,
      instrument: r.instrument_code,
      side: r.side,
      reason: r.reason,
      setBy: r.set_by,
      setAt: r.set_at,
    }));
  }

  /** Turn a kill switch on (`enabled: true`) or clear it. Idempotent at the row level. */
  async setKill(trx: Db, staffId: string, input: SetKillSwitch, meta: RequestMeta = NO_META): Promise<ServiceResult<{ changed: boolean }>> {
    if (!input.enabled) {
      return this.clearKill(trx, staffId, input, meta);
    }
    const instrument = input.scope === 'INSTRUMENT_SIDE' ? input.instrument : null;
    const side = input.scope === 'INSTRUMENT_SIDE' ? input.side : null;
    // the partial unique indexes allow one enabled row per scope/side; an existing one wins
    const inserted = await trx
      .insertInto('market_kill_switches')
      .values({ scope: input.scope, instrument_code: instrument, side, enabled: true, reason: input.reason ?? null, set_by: staffId })
      .onConflict((oc) => oc.doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!inserted) {
      return { ok: true, value: { changed: false } };
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'market.kill_set',
        entityType: 'market_kill_switch',
        entityId: inserted.id,
        after: { scope: input.scope, instrument, side, reason: input.reason ?? null },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { ok: true, value: { changed: true } };
  }

  async clearKill(trx: Db, staffId: string, input: SetKillSwitch, meta: RequestMeta = NO_META): Promise<ServiceResult<{ changed: boolean }>> {
    let query = trx.updateTable('market_kill_switches').set({ enabled: false }).where('enabled', '=', true).where('scope', '=', input.scope);
    if (input.scope === 'INSTRUMENT_SIDE') {
      query = query.where('instrument_code', '=', input.instrument).where('side', '=', input.side);
    }
    const cleared = await query.returning('id').execute();
    if (cleared.length === 0) {
      return { ok: true, value: { changed: false } };
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'market.kill_cleared',
        entityType: 'market_kill_switch',
        entityId: cleared[0]!.id,
        after: {
          scope: input.scope,
          instrument: input.scope === 'INSTRUMENT_SIDE' ? input.instrument : null,
          side: input.scope === 'INSTRUMENT_SIDE' ? input.side : null,
          reason: input.reason ?? null,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { ok: true, value: { changed: true } };
  }

  /** `market.closed_message_fa` does not affect money, so it changes directly (audited by settings). */
  async setClosedMessage(trx: Db, staffId: string, message: string): Promise<void> {
    await this.settings.setNonMoney({ key: 'market.closed_message_fa', value: message, actorStaffId: staffId }, trx);
  }

  async listSpecialDays(range?: { from: string; to: string }, trx?: Db): Promise<SpecialDayRecord[]> {
    let query = (trx ?? this.db)
      .selectFrom('market_special_days')
      .select([
        'id',
        sql<string>`day::text`.as('day'),
        'kind',
        sql<string | null>`open_time::text`.as('open_time'),
        sql<string | null>`close_time::text`.as('close_time'),
        'extra_spread_ppm',
        'order_cap_mg',
        'message_fa',
      ])
      .orderBy('day', 'asc');
    if (range) {
      query = query.where(sql<boolean>`day BETWEEN ${range.from}::date AND ${range.to}::date`);
    }
    const rows = await query.execute();
    return rows.map((r) => ({
      id: r.id,
      day: r.day,
      kind: r.kind,
      openTime: r.open_time,
      closeTime: r.close_time,
      extraSpreadPpm: r.extra_spread_ppm,
      orderCapMg: r.order_cap_mg,
      messageFa: r.message_fa,
    }));
  }

  async upsertSpecialDay(trx: Db, staffId: string, input: SpecialDayUpsert, meta: RequestMeta = NO_META): Promise<SpecialDayView> {
    const values = {
      kind: input.kind,
      open_time: input.kind === 'SPECIAL' ? (input.openTime ?? null) : null,
      close_time: input.kind === 'SPECIAL' ? (input.closeTime ?? null) : null,
      extra_spread_ppm: input.kind === 'SPECIAL' && input.extraSpreadPpm !== undefined ? BigInt(input.extraSpreadPpm) : null,
      order_cap_mg: input.kind === 'SPECIAL' && input.orderCapMg !== undefined ? BigInt(input.orderCapMg) : null,
      message_fa: input.messageFa ?? null,
    };
    const row = await trx
      .insertInto('market_special_days')
      .values({ day: input.day, created_by: staffId, ...values })
      .onConflict((oc) => oc.column('day').doUpdateSet(values))
      .returning('id')
      .executeTakeFirstOrThrow();
    const [saved] = (await this.listSpecialDays({ from: input.day, to: input.day }, trx)).filter((d) => d.id === row.id);
    const view = specialDayView(saved!);
    await this.audit.append(
      { actorType: 'staff', actorId: staffId, action: 'market.special_day_saved', entityType: 'market_special_day', entityId: row.id, after: view, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return view;
  }

  async deleteSpecialDay(trx: Db, staffId: string, id: string, meta: RequestMeta = NO_META): Promise<boolean> {
    const [existing] = (await this.listSpecialDays(undefined, trx)).filter((d) => d.id === id);
    if (!existing) {
      return false;
    }
    await trx.deleteFrom('market_special_days').where('id', '=', id).execute();
    await this.audit.append(
      { actorType: 'staff', actorId: staffId, action: 'market.special_day_deleted', entityType: 'market_special_day', entityId: id, before: specialDayView(existing), ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return true;
  }

  async staffView(trx?: Db): Promise<StaffMarketView> {
    const db = trx ?? this.db;
    const [status, kills, closedMessageFa, { tradingHours }, specialDays] = await Promise.all([
      this.getStatus(db),
      this.activeKills(db),
      this.settings.getJson<string>('market.closed_message_fa', db),
      this.evaluateHours(db),
      this.listSpecialDays(undefined, db),
    ]);
    return {
      status,
      kills: kills.map((k) => ({ scope: k.scope, instrument: k.instrument, side: k.side, reason: k.reason, setAt: k.setAt.toISOString() })),
      closedMessageFa,
      tradingHours: tradingHoursView(tradingHours),
      specialDays: specialDays.map(specialDayView),
    };
  }
}
