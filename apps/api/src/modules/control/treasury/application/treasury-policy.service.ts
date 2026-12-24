import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, TREASURY_POLICY_KEYS, type TreasuryPoliciesRequest, type TreasuryPoliciesView } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import { errorBody } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { ApprovalState, JsonValue } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { ApprovalsService } from '../../../platform/approvals/application/approvals.service.js';
import type { StaffActor } from '../../../platform/approvals/domain/approval.types.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';

type PolicyKey = (typeof TREASURY_POLICY_KEYS)[number];
type JsonObject = { [k: string]: JsonValue };

const FLOOR_FIELDS = ['minCompanyGoldMg', 'freeLiquidityToman', 'profitToGoldPpm'] as const;
const HEDGE_FIELDS = ['targetMg', 'bandMg'] as const;

const asObject = (v: JsonValue | undefined): JsonObject => (v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v) ? v : {});
const field = (o: JsonObject, k: string): string => {
  const v = o[k];
  return typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : '0';
};

/**
 * Treasury policies (brief §12, P5-30): the floors in `treasury.floors` and the gold target and band
 * in `hedging.policy`. A change is never applied here: each changed key becomes an
 * UPDATE_SETTING_MONEY approval carrying the whole new value, and a different person approves it.
 */
@Injectable()
export class TreasuryPolicyService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {}

  async view(db: Db = this.db): Promise<TreasuryPoliciesView> {
    const [floors, hedge, pending] = await Promise.all([
      this.settings.getEffective('treasury.floors', db),
      this.settings.getEffective('hedging.policy', db),
      this.pending(db),
    ]);
    const f = asObject(floors?.value);
    const h = asObject(hedge?.value);
    return {
      minCompanyGoldMg: field(f, 'minCompanyGoldMg'),
      freeLiquidityToman: field(f, 'freeLiquidityToman'),
      profitToGoldPpm: field(f, 'profitToGoldPpm'),
      targetMg: field(h, 'targetMg'),
      bandMg: field(h, 'bandMg'),
      taxRatePpm: null,
      pending,
    };
  }

  async request(trx: Db, staff: StaffActor, body: TreasuryPoliciesRequest, meta: RequestMeta): Promise<HandlerResult> {
    // one policy change at a time, so two requests never both pass the pending check
    await sql`SELECT pg_advisory_xact_lock(hashtext('treasury.policies'))`.execute(trx);
    const [floors, hedge, pending] = await Promise.all([
      this.settings.getEffective('treasury.floors', trx),
      this.settings.getEffective('hedging.policy', trx),
      this.pending(trx),
    ]);
    const current: Record<PolicyKey, JsonObject> = { 'treasury.floors': asObject(floors?.value), 'hedging.policy': asObject(hedge?.value) };
    const fields: Record<PolicyKey, readonly string[]> = { 'treasury.floors': FLOOR_FIELDS, 'hedging.policy': HEDGE_FIELDS };

    const changes: Array<{ key: PolicyKey; value: JsonObject }> = [];
    for (const key of TREASURY_POLICY_KEYS) {
      const next: JsonObject = { ...current[key] };
      let changed = false;
      for (const k of fields[key]) {
        const v = Number(body[k as keyof TreasuryPoliciesRequest]);
        if (next[k] !== v) changed = true;
        next[k] = v;
      }
      if (changed) changes.push({ key, value: next });
    }
    if (changes.length === 0) return refusal(422, ErrorCode.VALIDATION, 'No policy value changed');
    const waiting = changes.find((c) => pending.some((p) => p.key === c.key));
    if (waiting) return refusal(409, ErrorCode.CONFLICT, `A change to ${waiting.key} is already waiting for its second approval`);

    const submitted: Array<{ id: string; key: PolicyKey; state: ApprovalState }> = [];
    for (const c of changes) {
      const r = await this.approvals.request(trx, staff, { type: 'UPDATE_SETTING_MONEY', payload: { key: c.key, value: c.value } }, meta);
      if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
      submitted.push({ id: r.value.id, key: c.key, state: r.value.state });
    }
    return okResult(202, { approvals: submitted.map((s) => ({ id: s.id, type: 'UPDATE_SETTING_MONEY', key: s.key, state: s.state })) });
  }

  /** PENDING UPDATE_SETTING_MONEY approvals for a policy key, whoever submitted them. */
  private async pending(db: Db): Promise<TreasuryPoliciesView['pending']> {
    const rows = await db
      .selectFrom('approval_requests')
      .select(['id', 'created_at', sql<string>`payload_json->>'key'`.as('key')])
      .where('type', '=', 'UPDATE_SETTING_MONEY')
      .where('state', '=', 'PENDING')
      .where(sql<string>`payload_json->>'key'`, 'in', [...TREASURY_POLICY_KEYS])
      .orderBy('created_at')
      .execute();
    return rows.map((r) => ({ approvalId: r.id, key: r.key as PolicyKey, createdAt: r.created_at.toISOString() }));
  }
}
