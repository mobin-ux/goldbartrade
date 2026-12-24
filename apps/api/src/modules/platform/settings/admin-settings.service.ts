import { Inject, Injectable } from '@nestjs/common';
import {
  ADMIN_SETTING_FIELD_NAMES,
  ADMIN_SETTING_FIELDS,
  ErrorCode,
  EXPIRY_ACTIONS,
  NO_TRADE_RULES,
  type AdminSettingField,
  type AdminSettingsChange,
  type AdminSettingsView,
  type AdminSettingValues,
} from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../common/http.js';
import { errorBody } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { ApprovalState, JsonValue } from '../../../db/types.js';
import { ApprovalsService } from '../approvals/application/approvals.service.js';
import type { StaffActor } from '../approvals/domain/approval.types.js';
import type { HandlerResult } from '../idempotency/idempotency.service.js';
import { SettingsService } from './settings.service.js';
import { supportContentOf } from './support-content.js';

const KEY_TO_FIELD = new Map<string, AdminSettingField>(
  ADMIN_SETTING_FIELD_NAMES.map((f) => [ADMIN_SETTING_FIELDS[f], f]),
);

const intString = (v: JsonValue | undefined): string => (typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : '0');
const nullableIntString = (v: JsonValue | undefined): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : null;
const asObject = (v: JsonValue | undefined): Record<string, JsonValue> =>
  v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v) ? v : {};
const wholeOrNull = (v: JsonValue | undefined): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
const textOrNull = (v: JsonValue | undefined): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** `delivery.bar_sizes_mg` as whole mg strings (bad entries dropped). */
function barSizes(raw: JsonValue | undefined): string[] {
  return Array.isArray(raw) ? raw.flatMap((v) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? [String(v)] : [])) : [];
}

/** JSON with object keys sorted, so two values compare equal whatever their key order. */
function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`;
}

/** The stored JSON value of a field as the board sends it. */
function toStored(field: AdminSettingField, value: AdminSettingValues[AdminSettingField]): JsonValue {
  switch (field) {
    case 'autoApprovalCapMg':
    case 'autoApprovalCapCoins':
    case 'priceTolerancePpm':
    case 'singleApproverCapToman': {
      // the contract allows at most 15 digits, always a safe integer
      return Number(value);
    }
    case 'deliveryFees': {
      const fees = value as AdminSettingValues['deliveryFees'];
      return {
        bars: Object.fromEntries(Object.entries(fees.bars).map(([size, fee]) => [size, fee === null ? null : Number(fee)])),
        coin: fees.coin === null ? null : Number(fees.coin),
      };
    }
    case 'supportContent': {
      const c = value as AdminSettingValues['supportContent'];
      return {
        phone: c.phone, hours: c.hours, goldStorage: c.goldStorage, tradingHours: c.tradingHours, terms: c.terms, privacy: c.privacy,
      };
    }
    case 'deliveryGallery': {
      const g = value as AdminSettingValues['deliveryGallery'];
      return { name: g.name.trim(), address: textOrNull(g.address ?? undefined), hours: textOrNull(g.hours ?? undefined) };
    }
    default:
      return value as JsonValue;
  }
}

/**
 * AdminSettings: reads the desk, limits, payments and supervisory settings the board shows, and
 * saves a change. Money settings are submitted as UPDATE_SETTING_MONEY approvals (one per key,
 * refused while that key already waits); other settings change at once and are audited.
 */
@Injectable()
export class AdminSettingsService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {}

  private async values(db: Db): Promise<AdminSettingValues> {
    const v = async (f: AdminSettingField) => (await this.settings.require(ADMIN_SETTING_FIELDS[f], db)).value;
    const [rw, capMg, capCoins, tol, expiry, single, rule, sup, fees, gallery, lead, sizes, content] = await Promise.all([
      v('reviewWindowSeconds'),
      v('autoApprovalCapMg'),
      v('autoApprovalCapCoins'),
      v('priceTolerancePpm'),
      v('expiryAction'),
      v('singleApproverCapToman'),
      v('noTradeRule'),
      v('supervisoryEnabled'),
      v('deliveryFees'),
      v('deliveryGallery'),
      v('deliveryLeadHours'),
      this.deliverySizes(db),
      v('supportContent'),
    ]);
    const feeObj = asObject(fees);
    const barsObj = asObject(feeObj['bars']);
    const galleryObj = asObject(gallery);
    return {
      reviewWindowSeconds: typeof rw === 'number' ? rw : 0,
      autoApprovalCapMg: intString(capMg),
      autoApprovalCapCoins: intString(capCoins),
      priceTolerancePpm: intString(tol),
      // unknown stored values show as the behaviour the server falls back to
      expiryAction: (EXPIRY_ACTIONS as readonly unknown[]).includes(expiry) ? (expiry as AdminSettingValues['expiryAction']) : 'auto_reject',
      singleApproverCapToman: intString(single),
      noTradeRule: (NO_TRADE_RULES as readonly unknown[]).includes(rule) ? (rule as AdminSettingValues['noTradeRule']) : 'manual_review',
      supervisoryEnabled: sup === true,
      deliveryFees: { bars: Object.fromEntries(sizes.map((size) => [size, wholeOrNull(barsObj[size])])), coin: wholeOrNull(feeObj['coin']) },
      deliveryGallery: { name: textOrNull(galleryObj['name']) ?? '', address: textOrNull(galleryObj['address']), hours: textOrNull(galleryObj['hours']) },
      deliveryLeadHours: typeof lead === 'number' && Number.isSafeInteger(lead) && lead >= 0 ? lead : 0,
      supportContent: supportContentOf(content),
    };
  }

  private async deliverySizes(db: Db): Promise<string[]> {
    return barSizes((await this.settings.require('delivery.bar_sizes_mg', db)).value);
  }

  async view(db: Db = this.db): Promise<AdminSettingsView> {
    const [values, holdHours, tiers, instruments, account, pending, sizes] = await Promise.all([
      this.values(db),
      this.settings.getInt('payments.no_trade_hold_hours', db),
      this.settings.getJson('kyc.tier_limits', db),
      db.selectFrom('instruments').select(['code', 'min_order']).orderBy('code', 'desc').execute(),
      db
        .selectFrom('company_receiving_accounts')
        .select(['iban', 'holder_name'])
        .where('active', '=', true)
        .orderBy('created_at')
        .limit(1)
        .executeTakeFirst(),
      this.pending(db),
      this.deliverySizes(db),
    ]);
    const feePpm: Record<string, string> = {};
    for (const i of instruments) {
      const fee = await this.settings.getEffective(`fees.commission_ppm.${i.code}`, db);
      feePpm[i.code] = intString(fee?.value ?? (await this.settings.require('fees.commission_ppm', db)).value);
    }
    const tierRows: AdminSettingsView['tiers'] = {};
    for (const [level, raw] of Object.entries(asObject(tiers))) {
      const t = asObject(raw);
      tierRows[level] = {
        maxOrderMg: nullableIntString(t['maxOrderMg']),
        dailyBuyToman: nullableIntString(t['dailyBuyToman']),
        dailyWithdrawalToman: nullableIntString(t['dailyWithdrawalToman']),
      };
    }
    return {
      values,
      noTradeHoldHours: holdHours,
      feePpm,
      minOrder: Object.fromEntries(instruments.map((i) => [i.code, i.min_order.toString()])),
      tiers: tierRows,
      receivingAccount: account ? { ibanLast4: account.iban.slice(-4), holderName: account.holder_name } : null,
      deliverySizesMg: sizes,
      pending,
    };
  }

  async change(trx: Db, staff: StaffActor, body: AdminSettingsChange, meta: RequestMeta): Promise<HandlerResult> {
    // one settings save at a time, so two saves never both pass the pending check
    await sql`SELECT pg_advisory_xact_lock(hashtext('admin.settings'))`.execute(trx);
    const [current, pending] = await Promise.all([this.values(trx), this.pending(trx)]);
    const changed = ADMIN_SETTING_FIELD_NAMES.filter(
      (f) => body[f] !== undefined && canonical(toStored(f, body[f] as AdminSettingValues[AdminSettingField])) !== canonical(toStored(f, current[f])),
    );
    if (changed.length === 0) {
      return { status: 422, body: errorBody(ErrorCode.VALIDATION, 'No setting changed') };
    }
    if (body.deliveryFees !== undefined) {
      // a fee for every size on offer and nothing else (P6-2)
      const offered = Object.keys(current.deliveryFees.bars).sort();
      if (canonical(Object.keys(body.deliveryFees.bars).sort()) !== canonical(offered)) {
        return { status: 422, body: errorBody(ErrorCode.VALIDATION, 'Delivery fees must list exactly the bar sizes on offer') };
      }
    }
    const waiting = changed.find((f) => pending.some((p) => p.field === f));
    if (waiting) {
      return { status: 409, body: errorBody(ErrorCode.CONFLICT, `A change to ${ADMIN_SETTING_FIELDS[waiting]} is already waiting for its second approval`) };
    }

    const approvals: Array<{ id: string; field: AdminSettingField; state: ApprovalState }> = [];
    const applied: AdminSettingField[] = [];
    for (const field of changed) {
      const key = ADMIN_SETTING_FIELDS[field];
      const value = toStored(field, body[field] as AdminSettingValues[AdminSettingField]);
      const setting = await this.settings.require(key, trx);
      if (setting.affectsMoney) {
        const r = await this.approvals.request(trx, staff, { type: 'UPDATE_SETTING_MONEY', payload: { key, value } }, meta);
        if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
        approvals.push({ id: r.value.id, field, state: r.value.state });
      } else {
        await this.settings.setNonMoney({ key, value, actorStaffId: staff.id }, trx);
        applied.push(field);
      }
    }
    return {
      status: approvals.some((a) => a.state === 'PENDING') ? 202 : 200,
      body: { approvals: approvals.map((a) => ({ id: a.id, type: 'UPDATE_SETTING_MONEY', field: a.field, state: a.state })), applied },
    };
  }

  /** PENDING UPDATE_SETTING_MONEY approvals for a key the board edits, whoever submitted them. */
  private async pending(db: Db): Promise<AdminSettingsView['pending']> {
    const rows = await db
      .selectFrom('approval_requests')
      .select(['id', 'created_at', sql<string>`payload_json->>'key'`.as('key')])
      .where('type', '=', 'UPDATE_SETTING_MONEY')
      .where('state', '=', 'PENDING')
      .where(sql<string>`payload_json->>'key'`, 'in', [...KEY_TO_FIELD.keys()])
      .orderBy('created_at')
      .execute();
    return rows.flatMap((r) => {
      const field = KEY_TO_FIELD.get(r.key);
      return field ? [{ approvalId: r.id, field, createdAt: r.created_at.toISOString() }] : [];
    });
  }
}
