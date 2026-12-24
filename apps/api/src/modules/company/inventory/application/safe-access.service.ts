import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type SafeSessionView } from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { SafeAccessLogTable, SafePurpose } from '../../../../db/types.js';
import { concurrentModification, iso, okResult, refusal } from '../../../customer-access/common/results.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { canConfirm, checkSafeSession } from '../domain/safe.js';
import type { TreasuryStaff } from './staff-actor.js';

export type SafeRow = Selectable<SafeAccessLogTable>;
type SafeViewRow = SafeRow & { opener_name: string | null; confirmer_name: string | null };

function safeView(r: SafeViewRow): SafeSessionView {
  return {
    id: r.id,
    purpose: r.purpose,
    state: r.state,
    openerId: r.opener_id,
    openerName: r.opener_name,
    confirmerId: r.confirmer_id,
    confirmerName: r.confirmer_name,
    requestedAt: r.requested_at.toISOString(),
    openedAt: iso(r.opened_at),
    closedAt: iso(r.closed_at),
    note: r.note,
    version: r.version,
  };
}

const SESSION_REFUSAL = {
  NOT_OPEN: 'The safe session is not open (it needs a second person to confirm)',
  WRONG_PURPOSE: 'The safe session was opened for a different purpose',
  NOT_PARTICIPANT: 'Only the two people named on the safe session may act in it',
} as const;

/**
 * Dual-control safe access (P4-3). One person requests, a different person confirms (both
 * signed in), then stock actions run inside the OPEN session; every step is audited.
 */
@Injectable()
export class SafeAccessService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private rows(db: Db) {
    return db
      .selectFrom('safe_access_log as s')
      .leftJoin('staff_users as o', 'o.id', 's.opener_id')
      .leftJoin('staff_users as c', 'c.id', 's.confirmer_id')
      .selectAll('s')
      .select(['o.display_name as opener_name', 'c.display_name as confirmer_name']);
  }

  async view(db: Db, id: string): Promise<SafeSessionView | null> {
    const row = await this.rows(db).where('s.id', '=', id).executeTakeFirst();
    return row ? safeView(row) : null;
  }

  async list(db: Db = this.db): Promise<{ active: SafeSessionView[]; recent: SafeSessionView[] }> {
    const [active, recent] = await Promise.all([
      this.rows(db).where('s.state', 'in', ['AWAITING_CONFIRM', 'OPEN']).orderBy('s.requested_at', 'desc').limit(20).execute(),
      this.rows(db).orderBy('s.requested_at', 'desc').limit(20).execute(),
    ]);
    return { active: active.map(safeView), recent: recent.map(safeView) };
  }

  private async lock(trx: Db, id: string): Promise<SafeRow | undefined> {
    return trx.selectFrom('safe_access_log').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  /**
   * For a stock action: the session must stay OPEN until the caller commits (FOR SHARE blocks a
   * concurrent close). Returns a refusal, or null when the actor may proceed.
   */
  async requireOpen(trx: Db, id: string, purpose: SafePurpose, actorId: string): Promise<HandlerResult | null> {
    const s = await trx.selectFrom('safe_access_log').selectAll().where('id', '=', id).forShare().executeTakeFirst();
    if (!s) return refusal(404, ErrorCode.NOT_FOUND, 'Safe session not found');
    const check = checkSafeSession(s, purpose, actorId);
    if (check === 'OK') return null;
    return refusal(check === 'NOT_PARTICIPANT' ? 403 : 409, ErrorCode.SAFE_SESSION_REQUIRED, SESSION_REFUSAL[check]);
  }

  private async answer(trx: Db, id: string, status = 200): Promise<HandlerResult> {
    return okResult(status, { session: await this.view(trx, id) });
  }

  async open(trx: Db, staff: TreasuryStaff, input: { purpose: SafePurpose; note: string | null }, meta: RequestMeta): Promise<HandlerResult> {
    const row = await trx
      .insertInto('safe_access_log')
      .values({ purpose: input.purpose, state: 'AWAITING_CONFIRM', opener_id: staff.id, note: input.note })
      .returningAll()
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'safe.requested', entityType: 'safe_session', entityId: row.id, after: { purpose: row.purpose, state: row.state }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return this.answer(trx, row.id, 201);
  }

  async confirm(trx: Db, staff: TreasuryStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const s = await this.lock(trx, id);
    if (!s) return refusal(404, ErrorCode.NOT_FOUND, 'Safe session not found');
    if (s.state !== 'AWAITING_CONFIRM') return refusal(409, ErrorCode.ILLEGAL_STATE, `Safe session is ${s.state}`);
    if (s.opener_id === staff.id && (await twoPersonRequired(trx))) return refusal(403, ErrorCode.DUAL_CONTROL_REQUIRED, 'A different person must confirm the safe opening');
    if (!canConfirm(staff.permissions)) return refusal(403, ErrorCode.FORBIDDEN, 'open_safe or second_approval_money_price required to confirm');
    const updated = await trx
      .updateTable('safe_access_log')
      .set({ state: 'OPEN', confirmer_id: staff.id, opened_at: sql<Date>`now()`, version: s.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', id)
      .where('version', '=', s.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'safe.opened', entityType: 'safe_session', entityId: id, before: { state: s.state }, after: { state: 'OPEN', openerId: s.opener_id, confirmerId: staff.id }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return this.answer(trx, id);
  }

  /** OPEN → CLOSED, or an unconfirmed request → CANCELLED. Either named person, or any `open_safe` holder. */
  async close(trx: Db, staff: TreasuryStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const s = await this.lock(trx, id);
    if (!s) return refusal(404, ErrorCode.NOT_FOUND, 'Safe session not found');
    if (s.state !== 'AWAITING_CONFIRM' && s.state !== 'OPEN') return refusal(409, ErrorCode.ILLEGAL_STATE, `Safe session is ${s.state}`);
    const participant = staff.id === s.opener_id || staff.id === s.confirmer_id;
    if (!participant && !staff.permissions.has('open_safe')) return refusal(403, ErrorCode.FORBIDDEN, 'Only a named person or open_safe may close the safe');
    const next = s.state === 'OPEN' ? 'CLOSED' : 'CANCELLED';
    const updated = await trx
      .updateTable('safe_access_log')
      .set({ state: next, closed_at: sql<Date>`now()`, closed_by: staff.id, version: s.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', id)
      .where('version', '=', s.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: next === 'CLOSED' ? 'safe.closed' : 'safe.cancelled', entityType: 'safe_session', entityId: id, before: { state: s.state }, after: { state: next }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return this.answer(trx, id);
  }
}
