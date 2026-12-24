import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue, SettingsTable } from '../../../db/types.js';
import { AuditService } from '../audit/audit.service.js';

export type SettingValueType = SettingsTable['value_type'];

export interface EffectiveSetting {
  key: string;
  value: JsonValue;
  valueType: SettingValueType;
  affectsMoney: boolean;
  effectiveFrom: Date;
}

export class SettingNotFoundError extends Error {
  constructor(key: string) {
    super(`Setting not found: ${key}`);
    this.name = 'SettingNotFoundError';
  }
}

export class SettingRequiresApprovalError extends Error {
  constructor(key: string) {
    super(`Setting ${key} affects money or price and can only change through an approved request`);
    this.name = 'SettingRequiresApprovalError';
  }
}

export class SettingValueError extends Error {
  constructor(key: string, expected: SettingValueType) {
    super(`Setting ${key} expects a ${expected} value`);
    this.name = 'SettingValueError';
  }
}

/** A spread or fee outside 0 … `pricing.max_spread_fee_ppm`. */
export class SettingLimitError extends Error {
  constructor(
    key: string,
    readonly limitPpm: number,
  ) {
    super(`Setting ${key} must be between 0 and ${limitPpm} ppm (pricing.max_spread_fee_ppm)`);
    this.name = 'SettingLimitError';
  }
}

const SPREAD_FEE_LIMIT_KEY = 'pricing.max_spread_fee_ppm';
/** The shared key or one instrument's own key (`….GOLD_750`). */
const SPREAD_FEE_KEY = /^(pricing\.(buy|sell)_spread_ppm|fees\.commission_ppm)(\.|$)/;

export function isValueOfType(value: unknown, type: SettingValueType): boolean {
  switch (type) {
    case 'integer':
      return typeof value === 'number' && Number.isSafeInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'json':
      return value !== undefined;
  }
}

/**
 * Versioned settings (brief §6.2): rows are append-only; the effective value of a key is the row
 * with the latest `effective_from <= now()` (database clock). Settings flagged `affects_money`
 * only change through an approved request (`applyApproved`).
 */
@Injectable()
export class SettingsService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async getEffective(key: string, trx?: Db): Promise<EffectiveSetting | undefined> {
    const row = await (trx ?? this.db)
      .selectFrom('settings')
      .selectAll()
      .where('key', '=', key)
      .where('effective_from', '<=', sql<Date>`now()`)
      .orderBy('effective_from', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row && this.toEffective(row);
  }

  async require(key: string, trx?: Db): Promise<EffectiveSetting> {
    const found = await this.getEffective(key, trx);
    if (!found) {
      throw new SettingNotFoundError(key);
    }
    return found;
  }

  async getInt(key: string, trx?: Db): Promise<number> {
    const s = await this.require(key, trx);
    if (typeof s.value !== 'number' || !Number.isSafeInteger(s.value)) {
      throw new SettingValueError(key, 'integer');
    }
    return s.value;
  }

  /** Money-like integer settings (Toman, mg, ppm) as bigint so no float ever touches them. */
  async getBigInt(key: string, trx?: Db): Promise<bigint> {
    return BigInt(await this.getInt(key, trx));
  }

  async getBool(key: string, trx?: Db): Promise<boolean> {
    const s = await this.require(key, trx);
    if (typeof s.value !== 'boolean') {
      throw new SettingValueError(key, 'boolean');
    }
    return s.value;
  }

  async getJson<T extends JsonValue = JsonValue>(key: string, trx?: Db): Promise<T> {
    return (await this.require(key, trx)).value as T;
  }

  /** Effective value of every key. */
  async listEffective(trx?: Db): Promise<EffectiveSetting[]> {
    const { rows } = await sql<{
      key: string;
      value_json: JsonValue;
      value_type: SettingValueType;
      affects_money: boolean;
      effective_from: Date;
    }>`SELECT DISTINCT ON (key) key, value_json, value_type, affects_money, effective_from
         FROM settings
        WHERE effective_from <= now()
        ORDER BY key, effective_from DESC`.execute(trx ?? this.db);
    return rows.map((r) => ({
      key: r.key,
      value: r.value_json,
      valueType: r.value_type,
      affectsMoney: r.affects_money,
      effectiveFrom: r.effective_from,
    }));
  }

  /** Direct change for settings that do NOT affect money or price (e.g. security knobs). */
  async setNonMoney(
    input: { key: string; value: JsonValue; actorStaffId: string; effectiveFrom?: Date | undefined },
    trx: Db,
  ): Promise<EffectiveSetting> {
    const current = await this.require(input.key, trx);
    if (current.affectsMoney) {
      throw new SettingRequiresApprovalError(input.key);
    }
    return this.insertVersion(trx, {
      key: input.key,
      value: input.value,
      createdBy: input.actorStaffId,
      effectiveFrom: input.effectiveFrom,
      approvalRequestId: null,
    });
  }

  /** Called by the approved UPDATE_SETTING_MONEY command, inside the approving transaction. */
  async applyApproved(
    trx: Db,
    input: {
      key: string;
      value: JsonValue;
      effectiveFrom?: Date | undefined;
      approvalRequestId: string;
      createdBy: string;
    },
  ): Promise<EffectiveSetting> {
    return this.insertVersion(trx, input);
  }

  /**
   * The two-person rule itself (P1-15). It is marked `affects_money` so that no other way of changing a
   * setting reaches it; `TwoPersonRuleService` decides who may call this.
   */
  async setTwoPersonRule(trx: Db, input: { key: string; required: boolean; actorStaffId: string }): Promise<EffectiveSetting> {
    return this.insertVersion(trx, { key: input.key, value: input.required, createdBy: input.actorStaffId, approvalRequestId: null });
  }

  /**
   * Spreads and fees stay within `pricing.max_spread_fee_ppm` (P3-56). Checked for every way in: the
   * spread / fee request, a generic setting request, when it is made and again when it is approved.
   */
  async checkLimit(trx: Db, key: string, value: unknown): Promise<void> {
    if (!SPREAD_FEE_KEY.test(key) || typeof value !== 'number') return;
    const limit = await this.getInt(SPREAD_FEE_LIMIT_KEY, trx);
    if (value < 0 || value > limit) throw new SettingLimitError(key, limit);
  }

  private async insertVersion(
    trx: Db,
    input: {
      key: string;
      value: JsonValue;
      effectiveFrom?: Date | undefined;
      approvalRequestId: string | null;
      createdBy: string;
    },
  ): Promise<EffectiveSetting> {
    const latest = await trx
      .selectFrom('settings')
      .select(['value_type', 'affects_money', 'value_json'])
      .where('key', '=', input.key)
      .orderBy('effective_from', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (!latest) {
      throw new SettingNotFoundError(input.key);
    }
    if (!isValueOfType(input.value, latest.value_type)) {
      throw new SettingValueError(input.key, latest.value_type);
    }
    await this.checkLimit(trx, input.key, input.value);
    const row = await trx
      .insertInto('settings')
      .values({
        key: input.key,
        value_json: JSON.stringify(input.value),
        value_type: latest.value_type,
        affects_money: latest.affects_money,
        ...(input.effectiveFrom ? { effective_from: input.effectiveFrom } : {}),
        created_by: input.createdBy,
        approval_request_id: input.approvalRequestId,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: input.createdBy,
        action: 'setting.changed',
        entityType: 'setting',
        entityId: input.key,
        before: latest.value_json,
        after: input.value,
      },
      trx,
    );
    return this.toEffective(row);
  }

  private toEffective(row: {
    key: string;
    value_json: JsonValue;
    value_type: SettingValueType;
    affects_money: boolean;
    effective_from: Date;
  }): EffectiveSetting {
    return {
      key: row.key,
      value: row.value_json,
      valueType: row.value_type,
      affectsMoney: row.affects_money,
      effectiveFrom: row.effective_from,
    };
  }
}
