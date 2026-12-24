import { Inject, Injectable } from '@nestjs/common';
import { APPROVAL_TYPES, ErrorCode, type ApprovalType } from '@sharghi/contracts';
import { sql } from 'kysely';
import { fail, type RequestMeta, type ServiceResult } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { ApprovalState, JsonValue } from '../../../../db/types.js';
import { AuditService } from '../../audit/audit.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';
import { isSelfApproval, nextApprovalState } from '../domain/approval.state-machine.js';
import {
  CHECKER_PERMISSION,
  SUBMIT_PERMISSION,
  type ApprovalRecord,
  type StaffActor,
} from '../domain/approval.types.js';
import { ApprovalHandlerRegistry } from './approval-handler.registry.js';
import { twoPersonRequired } from './two-person.js';

const NO_META: RequestMeta = { ip: null, userAgent: null };

interface ApprovalRow {
  id: string;
  type: string;
  state: ApprovalState;
  payload_json: JsonValue;
  maker_id: string;
  checker_id: string | null;
  outcome: string | null;
  version: number;
  created_at: Date;
  decided_at: Date | null;
}

function toRecord(row: ApprovalRow): ApprovalRecord {
  return {
    id: row.id,
    type: row.type,
    state: row.state,
    payload: row.payload_json,
    makerId: row.maker_id,
    checkerId: row.checker_id,
    outcome: row.outcome,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

/**
 * Generic maker-checker module (brief §13). Stores the exact command, the maker, the checker and
 * the outcome; approval executes the stored command in ONE transaction. The maker can never decide
 * their own request (service guard here + the `approval_maker_not_checker` trigger in the database)
 * unless the general manager switched the two-person rule off (P1-15).
 *
 * Every method takes the caller's transaction (`trx`) and returns a `ServiceResult` for expected
 * failures so the caller can commit audit rows written before the refusal.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
  ) {}

  async submit(
    trx: Db,
    maker: StaffActor,
    input: { type: string; payload: JsonValue },
    meta: RequestMeta = NO_META,
  ): Promise<ServiceResult<ApprovalRecord>> {
    if (!(APPROVAL_TYPES as readonly string[]).includes(input.type)) {
      return fail(422, ErrorCode.VALIDATION, `Unknown approval type ${input.type}`);
    }
    const type = input.type as ApprovalType;
    if (!maker.permissions.has(SUBMIT_PERMISSION[type])) {
      return fail(403, ErrorCode.FORBIDDEN, 'Missing permission to submit this approval type');
    }
    const handler = this.registry.get(type);
    if (!handler) {
      return fail(422, ErrorCode.APPROVAL_TYPE_UNSUPPORTED, `Approval type ${type} has no handler yet`);
    }
    const invalid = handler.validatePayload(input.payload);
    if (invalid !== undefined) {
      return fail(400, ErrorCode.VALIDATION, invalid);
    }
    await handler.checkSubmit?.(trx, input.payload);

    const row = await trx
      .insertInto('approval_requests')
      .values({ type, payload_json: JSON.stringify(input.payload), maker_id: maker.id })
      .returningAll()
      .executeTakeFirstOrThrow();

    await this.audit.append(
      {
        actorType: 'staff',
        actorId: maker.id,
        action: 'approval.submitted',
        entityType: 'approval_request',
        entityId: row.id,
        after: { type, state: 'PENDING' },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    await this.outbox.enqueue(
      {
        type: 'approval.submitted',
        aggregateType: 'approval_request',
        aggregateId: row.id,
        payload: { approvalId: row.id, type, makerId: maker.id },
      },
      trx,
    );
    return { ok: true, value: toRecord(row) };
  }

  /** `submit`, then `settle`: for callers with nothing of their own to record in between. */
  async request(
    trx: Db,
    maker: StaffActor,
    input: { type: string; payload: JsonValue },
    meta: RequestMeta = NO_META,
  ): Promise<ServiceResult<ApprovalRecord>> {
    const submitted = await this.submit(trx, maker, input, meta);
    return submitted.ok ? this.settle(trx, maker, submitted.value, meta) : submitted;
  }

  /**
   * With the two-person rule off, a maker who may approve carries out their own request at once. A
   * maker without that permission still waits for someone who has it: the switch removes the second
   * person, never a permission.
   */
  async settle(trx: Db, maker: StaffActor, record: ApprovalRecord, meta: RequestMeta = NO_META): Promise<ServiceResult<ApprovalRecord>> {
    if (!maker.permissions.has(CHECKER_PERMISSION) || (await twoPersonRequired(trx))) {
      return { ok: true, value: record };
    }
    return this.approve(trx, maker, record.id, meta);
  }

  async approve(trx: Db, checker: StaffActor, id: string, meta: RequestMeta = NO_META): Promise<ServiceResult<ApprovalRecord>> {
    const gate = await this.lockForDecision(trx, checker, id, meta, 'approve');
    if (!gate.ok) {
      return gate;
    }
    const row = gate.value;
    const handler = this.registry.get(row.type);
    if (!handler) {
      return fail(422, ErrorCode.APPROVAL_TYPE_UNSUPPORTED, `Approval type ${row.type} has no handler yet`);
    }
    const to = nextApprovalState(row.state, 'approve');
    // Execute the stored command in this same transaction; a throw rolls everything back.
    const outcome = await handler.execute(trx, {
      requestId: row.id,
      type: row.type,
      payload: row.payload_json,
      makerId: row.maker_id,
      checkerId: checker.id,
    });
    const record = await this.markDecided(trx, row, to, checker.id, outcome);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: checker.id,
        action: 'approval.approved',
        entityType: 'approval_request',
        entityId: row.id,
        before: { state: row.state },
        after: { state: to, type: row.type, makerId: row.maker_id, ...(row.maker_id === checker.id ? { onePerson: true } : {}) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    await this.outbox.enqueue(
      {
        type: 'approval.approved',
        aggregateType: 'approval_request',
        aggregateId: row.id,
        payload: { approvalId: row.id, type: row.type, makerId: row.maker_id, checkerId: checker.id },
      },
      trx,
    );
    return { ok: true, value: record };
  }

  async reject(
    trx: Db,
    checker: StaffActor,
    id: string,
    reason: string,
    meta: RequestMeta = NO_META,
  ): Promise<ServiceResult<ApprovalRecord>> {
    const gate = await this.lockForDecision(trx, checker, id, meta, 'reject');
    if (!gate.ok) {
      return gate;
    }
    const row = gate.value;
    const to = nextApprovalState(row.state, 'reject');
    const record = await this.markDecided(trx, row, to, checker.id, reason);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: checker.id,
        action: 'approval.rejected',
        entityType: 'approval_request',
        entityId: row.id,
        before: { state: row.state },
        after: { state: to, type: row.type, makerId: row.maker_id, ...(row.maker_id === checker.id ? { onePerson: true } : {}) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    await this.outbox.enqueue(
      {
        type: 'approval.rejected',
        aggregateType: 'approval_request',
        aggregateId: row.id,
        payload: { approvalId: row.id, type: row.type, makerId: row.maker_id, checkerId: checker.id },
      },
      trx,
    );
    return { ok: true, value: record };
  }

  async get(id: string, trx?: Db): Promise<ApprovalRecord | undefined> {
    const row = await (trx ?? this.db)
      .selectFrom('approval_requests')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    return row && toRecord(row);
  }

  async list(options: { state?: ApprovalState; limit?: number } = {}): Promise<ApprovalRecord[]> {
    let query = this.db
      .selectFrom('approval_requests')
      .selectAll()
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(Math.min(Math.max(options.limit ?? 50, 1), 200));
    if (options.state) {
      query = query.where('state', '=', options.state);
    }
    return (await query.execute()).map(toRecord);
  }

  /** Display names of staff users (makers and checkers shown next to requests). */
  async staffNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db.selectFrom('staff_users').select(['id', 'display_name']).where('id', 'in', unique).execute();
    return new Map(rows.map((r) => [r.id, r.display_name]));
  }

  /** Shared guards for approve/reject: permission, row lock, state, maker != checker (while the rule is on). */
  private async lockForDecision(
    trx: Db,
    checker: StaffActor,
    id: string,
    meta: RequestMeta,
    event: 'approve' | 'reject',
  ): Promise<ServiceResult<ApprovalRow>> {
    if (!checker.permissions.has(CHECKER_PERMISSION)) {
      return fail(403, ErrorCode.FORBIDDEN, 'Missing second-approval permission');
    }
    const row = await trx
      .selectFrom('approval_requests')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!row) {
      return fail(404, ErrorCode.NOT_FOUND, 'Approval request not found');
    }
    if (row.state !== 'PENDING') {
      return fail(409, ErrorCode.APPROVAL_NOT_PENDING, `Approval request is already ${row.state}`);
    }
    if (isSelfApproval(row.maker_id, checker.id) && (await twoPersonRequired(trx))) {
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: checker.id,
          action: 'approval.self_decision_denied',
          entityType: 'approval_request',
          entityId: row.id,
          after: { event, type: row.type },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      return fail(403, ErrorCode.MAKER_CHECKER_VIOLATION, 'The maker cannot decide their own request');
    }
    return { ok: true, value: row };
  }

  private async markDecided(
    trx: Db,
    row: ApprovalRow,
    to: ApprovalState,
    checkerId: string,
    outcome: string,
  ): Promise<ApprovalRecord> {
    // optimistic concurrency on top of the row lock: state and version must still match
    const updated = await trx
      .updateTable('approval_requests')
      .set({
        state: to,
        checker_id: checkerId,
        outcome,
        decided_at: sql<Date>`now()`,
        version: row.version + 1,
      })
      .where('id', '=', row.id)
      .where('state', '=', 'PENDING')
      .where('version', '=', row.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) {
      throw new Error(`Approval request ${row.id} changed concurrently`);
    }
    return toRecord(updated);
  }
}
