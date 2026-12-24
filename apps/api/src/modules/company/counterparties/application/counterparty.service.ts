import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type ApprovalType,
  type CounterpartyCreate,
  type CounterpartyDetail,
  type CounterpartyUpdate,
  type CounterpartyView,
  type SuspendCounterpartyPayload,
  type UpdateCounterpartyCreditPayload,
} from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import { uuidv7 } from 'uuidv7';
import type { RequestMeta } from '../../../../common/http.js';
import { errorBody } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { ApprovalState, CounterpartiesTable, CounterpartyStatus, CounterpartyType, JsonValue } from '../../../../db/types.js';
import { concurrentModification, okResult, refusal } from '../../../customer-access/common/results.js';
import { ApprovalsService } from '../../../platform/approvals/application/approvals.service.js';
import type { ApprovalExecutionContext } from '../../../platform/approvals/domain/approval.types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import type { TreasuryStaff } from '../../inventory/application/staff-actor.js';
import { loadTradeViews } from '../../hedging/application/hedge-trade.view.js';
import { computeScore, creditHeadroom, mergeMetrics, metricsFromHistory, parseMetrics, parseTerms, parseTunables, unitOfType } from '../domain/counterparty.js';

export type CounterpartyRow = Selectable<CounterpartiesTable>;

const CP_APPROVAL_TYPES: readonly ApprovalType[] = ['SUSPEND_COUNTERPARTY', 'UPDATE_COUNTERPARTY_CREDIT'];

interface PendingApproval {
  id: string;
  type: ApprovalType;
  createdAt: string;
}

export function counterpartyView(r: CounterpartyRow, pending: readonly PendingApproval[] = []): CounterpartyView {
  const limit = r.credit_limit_irr;
  const used = r.credit_used_irr;
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    unit: r.unit,
    settlementTerms: parseTerms(r.settlement_terms_json),
    minLot: r.min_lot.toString(),
    maxLot: r.max_lot.toString(),
    creditLimitIrr: limit.toString(),
    creditUsedIrr: used.toString(),
    creditHeadroomIrr: creditHeadroom(limit, used).toString(),
    creditUsedPpm: limit === 0n ? null : ((used * 1_000_000n) / limit).toString(),
    weightToleranceMgPer100g: r.weight_tolerance_mg_per_100g.toString(),
    status: r.status,
    statusReason: r.status_reason,
    score: r.score,
    metrics: parseMetrics(r.metrics_json),
    pendingApprovals: [...pending],
    version: r.version,
    createdAt: r.created_at.toISOString(),
  };
}

/**
 * Counterparties (Phase 4 slice 2). Terms and LIMITED status are direct edits; the credit limit
 * and suspension change only when a second person approves the stored command (P4-8).
 */
@Injectable()
export class CounterpartyService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  private async pendingFor(db: Db, ids: readonly string[]): Promise<Map<string, PendingApproval[]>> {
    const out = new Map<string, PendingApproval[]>();
    if (ids.length === 0) return out;
    const rows = await db
      .selectFrom('approval_requests')
      .select(['id', 'type', 'created_at', sql<string>`payload_json->>'counterpartyId'`.as('cp')])
      .where('state', '=', 'PENDING')
      .where('type', 'in', [...CP_APPROVAL_TYPES])
      .where(sql<string>`payload_json->>'counterpartyId'`, 'in', [...ids])
      .orderBy('created_at')
      .execute();
    for (const r of rows) {
      const list = out.get(r.cp) ?? [];
      list.push({ id: r.id, type: r.type as ApprovalType, createdAt: r.created_at.toISOString() });
      out.set(r.cp, list);
    }
    return out;
  }

  async list(q: { type?: CounterpartyType | undefined; status?: CounterpartyStatus | undefined }): Promise<CounterpartyView[]> {
    let query = this.db.selectFrom('counterparties').selectAll();
    if (q.type) query = query.where('type', '=', q.type);
    if (q.status) query = query.where('status', '=', q.status);
    const rows = await query.orderBy('score', 'desc').orderBy('name').execute();
    const pending = await this.pendingFor(this.db, rows.map((r) => r.id));
    return rows.map((r) => counterpartyView(r, pending.get(r.id)));
  }

  async view(db: Db, id: string): Promise<CounterpartyView | null> {
    const row = await db.selectFrom('counterparties').selectAll().where('id', '=', id).executeTakeFirst();
    if (!row) return null;
    return counterpartyView(row, (await this.pendingFor(db, [id])).get(id));
  }

  async detail(id: string): Promise<CounterpartyDetail | null> {
    const base = await this.view(this.db, id);
    if (!base) return null;
    const [{ trades }, open] = await Promise.all([
      loadTradeViews(this.db, { counterpartyId: id, limit: 10 }),
      this.db
        .selectFrom('hedge_trades as t')
        .innerJoin('hedge_cash_legs as cl', 'cl.hedge_trade_id', 't.id')
        .innerJoin('hedge_gold_legs as gl', 'gl.hedge_trade_id', 't.id')
        .select([
          sql<string>`COALESCE(SUM(t.quantity) FILTER (WHERE gl.state = 'PENDING_DELIVERY' AND gl.direction = 'RECEIVE'), 0)::text`.as('recv_qty'),
          sql<string>`COALESCE(SUM(t.quantity) FILTER (WHERE gl.state = 'PENDING_DELIVERY' AND gl.direction = 'DELIVER'), 0)::text`.as('pay_qty'),
          sql<string>`COALESCE(SUM(cl.amount_irr) FILTER (WHERE cl.state = 'PENDING' AND cl.direction = 'PAY'), 0)::text`.as('cash_pay'),
          sql<string>`COALESCE(SUM(cl.amount_irr) FILTER (WHERE cl.state = 'PENDING' AND cl.direction = 'RECEIVE'), 0)::text`.as('cash_recv'),
        ])
        .where('t.counterparty_id', '=', id)
        .where('t.state', '=', 'OPEN')
        .executeTakeFirstOrThrow(),
    ]);
    return {
      ...base,
      recentTrades: trades,
      openReceivableQty: open.recv_qty,
      openPayableQty: open.pay_qty,
      openCashPayableIrr: open.cash_pay,
      openCashReceivableIrr: open.cash_recv,
    };
  }

  lock(trx: Db, id: string): Promise<CounterpartyRow | undefined> {
    return trx.selectFrom('counterparties').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private async appendEvent(
    trx: Db,
    cpId: string,
    kind: string,
    actor: { type: 'staff' | 'system'; id: string | null },
    data: Record<string, JsonValue>,
    approvalRequestId: string | null = null,
  ): Promise<void> {
    await trx
      .insertInto('counterparty_events')
      .values({ counterparty_id: cpId, kind, actor_type: actor.type, actor_id: actor.id, approval_request_id: approvalRequestId, data_json: JSON.stringify(data) })
      .execute();
  }

  private async tunables(trx: Db) {
    return parseTunables((await this.settings.getEffective('counterparties.score', trx))?.value);
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------
  async create(trx: Db, staff: TreasuryStaff, input: CounterpartyCreate, meta: RequestMeta): Promise<HandlerResult> {
    const dup = await trx.selectFrom('counterparties').select('id').where('name', '=', input.name).executeTakeFirst();
    if (dup) return refusal(409, ErrorCode.CONFLICT, 'A counterparty with this name already exists');
    const metrics = mergeMetrics(input.metrics);
    const id = uuidv7();
    const row = await trx
      .insertInto('counterparties')
      .values({
        id,
        name: input.name,
        type: input.type,
        unit: unitOfType(input.type),
        settlement_terms_json: JSON.stringify(input.settlementTerms),
        min_lot: BigInt(input.minLot),
        max_lot: BigInt(input.maxLot),
        weight_tolerance_mg_per_100g: input.type === 'COIN' ? 0n : BigInt(input.weightToleranceMgPer100g),
        metrics_json: JSON.stringify(metrics),
        score: computeScore(metrics, await this.tunables(trx)),
        created_by: staff.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await this.appendEvent(trx, id, 'created', { type: 'staff', id: staff.id }, { name: row.name, type: row.type });
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'counterparty.created', entityType: 'counterparty', entityId: id, after: { name: row.name, type: row.type, minLot: input.minLot, maxLot: input.maxLot }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    let approval: JsonValue = null;
    if (input.creditLimitIrr && BigInt(input.creditLimitIrr) > 0n) {
      const submitted = await this.submit(trx, staff, 'UPDATE_COUNTERPARTY_CREDIT', { counterpartyId: id, creditLimitIrr: input.creditLimitIrr, reason: 'سقف اعتبار اولیه' }, meta);
      if (!submitted.ok) throw new Error(`credit approval submit failed: ${submitted.message}`);
      approval = { id: submitted.id, type: 'UPDATE_COUNTERPARTY_CREDIT', state: submitted.state };
    }
    return okResult(201, { counterparty: await this.view(trx, id), approval });
  }

  async update(trx: Db, staff: TreasuryStaff, id: string, input: CounterpartyUpdate, meta: RequestMeta): Promise<HandlerResult> {
    const cp = await this.lock(trx, id);
    if (!cp) return refusal(404, ErrorCode.NOT_FOUND, 'Counterparty not found');
    if (cp.version !== input.expectedVersion) throw concurrentModification();
    if (input.status && cp.status === 'SUSPENDED') return refusal(409, ErrorCode.ILLEGAL_STATE, 'A suspended counterparty is reactivated through an approval');
    const minLot = input.minLot ? BigInt(input.minLot) : cp.min_lot;
    const maxLot = input.maxLot ? BigInt(input.maxLot) : cp.max_lot;
    if (maxLot < minLot) return refusal(422, ErrorCode.VALIDATION, 'maxLot must be at least minLot');
    if (input.name && input.name !== cp.name) {
      const dup = await trx.selectFrom('counterparties').select('id').where('name', '=', input.name).where('id', '<>', id).executeTakeFirst();
      if (dup) return refusal(409, ErrorCode.CONFLICT, 'A counterparty with this name already exists');
    }
    const statusChanged = input.status !== undefined && input.status !== cp.status;
    const updated = await trx
      .updateTable('counterparties')
      .set({
        ...(input.name ? { name: input.name } : {}),
        ...(input.settlementTerms ? { settlement_terms_json: JSON.stringify(input.settlementTerms) } : {}),
        min_lot: minLot,
        max_lot: maxLot,
        ...(input.weightToleranceMgPer100g !== undefined && cp.type !== 'COIN' ? { weight_tolerance_mg_per_100g: BigInt(input.weightToleranceMgPer100g) } : {}),
        ...(statusChanged ? { status: input.status, status_reason: input.statusReason ?? null } : {}),
        version: cp.version + 1,
        updated_at: sql<Date>`now()`,
      })
      .where('id', '=', id)
      .where('version', '=', cp.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    const changes: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(input)) if (k !== 'expectedVersion' && v !== undefined) changes[k] = v as JsonValue;
    await this.appendEvent(trx, id, statusChanged ? 'status_changed' : 'terms_updated', { type: 'staff', id: staff.id }, changes);
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'counterparty.updated', entityType: 'counterparty', entityId: id, before: { status: cp.status, version: cp.version }, after: changes, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return okResult(200, { counterparty: await this.view(trx, id) });
  }

  private async submit(
    trx: Db,
    staff: TreasuryStaff,
    type: 'SUSPEND_COUNTERPARTY' | 'UPDATE_COUNTERPARTY_CREDIT',
    payload: Record<string, JsonValue>,
    meta: RequestMeta,
  ): Promise<{ ok: true; id: string; state: ApprovalState } | { ok: false; status: number; code: ErrorCode; message: string }> {
    const r = await this.approvals.request(trx, { id: staff.id, permissions: staff.permissions }, { type, payload }, meta);
    return r.ok ? { ok: true, id: r.value.id, state: r.value.state } : r;
  }

  /** Submits UPDATE_COUNTERPARTY_CREDIT (P4-8); a second person with second-approval rights decides. */
  async requestCredit(trx: Db, staff: TreasuryStaff, id: string, body: { creditLimitIrr: string; reason: string }, meta: RequestMeta): Promise<HandlerResult> {
    const cp = await trx.selectFrom('counterparties').select(['id', 'credit_limit_irr']).where('id', '=', id).executeTakeFirst();
    if (!cp) return refusal(404, ErrorCode.NOT_FOUND, 'Counterparty not found');
    if (BigInt(body.creditLimitIrr) === cp.credit_limit_irr) return refusal(409, ErrorCode.CONFLICT, 'The credit limit is already this value');
    const r = await this.submit(trx, staff, 'UPDATE_COUNTERPARTY_CREDIT', { counterpartyId: id, creditLimitIrr: body.creditLimitIrr, reason: body.reason }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    return okResult(202, { approval: { id: r.id, type: 'UPDATE_COUNTERPARTY_CREDIT', state: r.state } });
  }

  /** Submits SUSPEND_COUNTERPARTY (suspend or reactivate). */
  async requestSuspension(trx: Db, staff: TreasuryStaff, id: string, suspend: boolean, reason: string, meta: RequestMeta): Promise<HandlerResult> {
    const cp = await trx.selectFrom('counterparties').select(['id', 'status']).where('id', '=', id).executeTakeFirst();
    if (!cp) return refusal(404, ErrorCode.NOT_FOUND, 'Counterparty not found');
    if (suspend === (cp.status === 'SUSPENDED')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Counterparty is ${cp.status}`);
    const r = await this.submit(trx, staff, 'SUSPEND_COUNTERPARTY', { counterpartyId: id, suspend, reason }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    return okResult(202, { approval: { id: r.id, type: 'SUSPEND_COUNTERPARTY', state: r.state } });
  }

  /** Approved SUSPEND_COUNTERPARTY: runs inside the approving transaction. */
  async applySuspension(trx: Db, ctx: ApprovalExecutionContext, p: SuspendCounterpartyPayload): Promise<string> {
    const cp = await this.lock(trx, p.counterpartyId);
    if (!cp) throw new Error('Counterparty not found');
    const to: CounterpartyStatus = p.suspend ? 'SUSPENDED' : 'ACTIVE';
    if (p.suspend === (cp.status === 'SUSPENDED')) throw new Error(`Counterparty is already ${cp.status}`);
    const updated = await trx
      .updateTable('counterparties')
      .set({ status: to, status_reason: p.reason, status_approval_id: ctx.requestId, version: cp.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', cp.id)
      .where('version', '=', cp.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    await this.appendEvent(trx, cp.id, p.suspend ? 'suspended' : 'reactivated', { type: 'staff', id: ctx.checkerId }, { from: cp.status, to, reason: p.reason, makerId: ctx.makerId }, ctx.requestId);
    await this.audit.append(
      { actorType: 'staff', actorId: ctx.checkerId, action: p.suspend ? 'counterparty.suspended' : 'counterparty.reactivated', entityType: 'counterparty', entityId: cp.id, before: { status: cp.status }, after: { status: to, approvalId: ctx.requestId, makerId: ctx.makerId } },
      trx,
    );
    return `counterparty ${cp.name} ${to}`;
  }

  /** Approved UPDATE_COUNTERPARTY_CREDIT. */
  async applyCredit(trx: Db, ctx: ApprovalExecutionContext, p: UpdateCounterpartyCreditPayload): Promise<string> {
    const cp = await this.lock(trx, p.counterpartyId);
    if (!cp) throw new Error('Counterparty not found');
    const limit = BigInt(p.creditLimitIrr);
    const updated = await trx
      .updateTable('counterparties')
      .set({ credit_limit_irr: limit, credit_approval_id: ctx.requestId, version: cp.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', cp.id)
      .where('version', '=', cp.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    await this.appendEvent(
      trx,
      cp.id,
      'credit_changed',
      { type: 'staff', id: ctx.checkerId },
      { fromIrr: cp.credit_limit_irr.toString(), toIrr: limit.toString(), reason: p.reason, makerId: ctx.makerId },
      ctx.requestId,
    );
    await this.audit.append(
      { actorType: 'staff', actorId: ctx.checkerId, action: 'counterparty.credit_changed', entityType: 'counterparty', entityId: cp.id, before: { creditLimitIrr: cp.credit_limit_irr.toString() }, after: { creditLimitIrr: limit.toString(), approvalId: ctx.requestId, makerId: ctx.makerId } },
      trx,
    );
    return `counterparty ${cp.name} credit limit ${limit.toString()} IRR`;
  }

  /**
   * Hedging: move `credit_used_irr` by `delta` (positive on trade open, negative on settle /
   * cancel). Caller holds the counterparty row lock.
   */
  async adjustCreditUsed(trx: Db, cp: CounterpartyRow, delta: bigint): Promise<CounterpartyRow> {
    const next = cp.credit_used_irr + delta;
    const updated = await trx
      .updateTable('counterparties')
      .set({ credit_used_irr: next < 0n ? 0n : next, version: cp.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', cp.id)
      .where('version', '=', cp.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    return updated;
  }

  /**
   * P4-12: recompute metrics from terminal hedge trades (kept as entered while there are none)
   * and the score from the `counterparties.score` tunables.
   */
  async refreshScore(trx: Db, id: string): Promise<CounterpartyRow | null> {
    const cp = await this.lock(trx, id);
    if (!cp) return null;
    const { rows } = await sql<{ filled: number; cancelled: number; delivered: number; late_hours: number; discrepancies: number }>`
      SELECT count(*) FILTER (WHERE t.state IN ('SETTLED', 'DISCREPANCY'))::int AS filled,
             count(*) FILTER (WHERE t.state = 'CANCELLED')::int AS cancelled,
             count(*) FILTER (WHERE g.delivered_at IS NOT NULL)::int AS delivered,
             COALESCE(SUM(GREATEST(0, floor(extract(epoch FROM (g.delivered_at - t.settlement_due_at)) / 3600)))
                      FILTER (WHERE g.delivered_at IS NOT NULL), 0)::int AS late_hours,
             count(*) FILTER (WHERE g.state IN ('DISCREPANCY', 'DISCREPANCY_SETTLED'))::int AS discrepancies
        FROM hedge_trades t JOIN hedge_gold_legs g ON g.hedge_trade_id = t.id
       WHERE t.counterparty_id = ${id}`.execute(trx);
    const h = rows[0]!;
    const derived = metricsFromHistory({ filled: h.filled, cancelled: h.cancelled, delivered: h.delivered, lateHoursTotal: h.late_hours, discrepancies: h.discrepancies });
    const metrics = derived ?? parseMetrics(cp.metrics_json);
    const score = computeScore(metrics, await this.tunables(trx));
    if (score === cp.score && JSON.stringify(metrics) === JSON.stringify(parseMetrics(cp.metrics_json))) return cp;
    const updated = await trx
      .updateTable('counterparties')
      .set({ metrics_json: JSON.stringify(metrics), score, version: cp.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', id)
      .where('version', '=', cp.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.appendEvent(trx, id, 'score_refreshed', { type: 'system', id: null }, { score, metrics: { ...metrics } });
    return updated;
  }

  async refreshScoreCommand(trx: Db, id: string): Promise<HandlerResult> {
    const row = await this.refreshScore(trx, id);
    if (!row) return refusal(404, ErrorCode.NOT_FOUND, 'Counterparty not found');
    return okResult(200, { counterparty: await this.view(trx, id) });
  }
}
