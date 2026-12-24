import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { approvalRejectSchema, approvalSubmitSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  errorBody,
  getRequestMeta,
  parseBody,
  requireIdempotencyKey,
  sendIdempotent,
  type ServiceResult,
} from '../../../../common/http.js';
import type { HandlerResult } from '../../idempotency/idempotency.service.js';
import type { JsonValue } from '../../../../db/types.js';
import { ApprovalsService } from '../../approvals/application/approvals.service.js';
import type { ApprovalRecord } from '../../approvals/domain/approval.types.js';
import { IdempotencyService } from '../../idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../identity-access/http/auth.guards.js';

const uuidParam = z.string().uuid();
const listQuery = z.object({ state: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() });

function view(r: ApprovalRecord, names?: ReadonlyMap<string, string>): JsonValue {
  return {
    id: r.id,
    type: r.type,
    state: r.state,
    payload: r.payload,
    makerId: r.makerId,
    makerName: names?.get(r.makerId) ?? '',
    checkerId: r.checkerId,
    checkerName: r.checkerId ? (names?.get(r.checkerId) ?? '') : null,
    outcome: r.outcome,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  };
}

function toHandlerResult(r: ServiceResult<ApprovalRecord>, okStatus: number): HandlerResult {
  return r.ok
    ? { status: okStatus, body: { approval: view(r.value) } }
    : { status: r.status, body: errorBody(r.code, r.message) };
}

@Controller('v1/staff/approvals')
@UseGuards(StaffGuard)
export class ApprovalsController {
  constructor(
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() rawQuery: unknown): Promise<{ approvals: JsonValue[] }> {
    const query = parseBody(listQuery, rawQuery);
    const rows = await this.approvals.list(query.state ? { state: query.state } : {});
    const names = await this.approvals.staffNames(rows.flatMap((r) => (r.checkerId ? [r.makerId, r.checkerId] : [r.makerId])));
    return { approvals: rows.map((r) => view(r, names)) };
  }

  /** Submitting needs the per-type permission, which the service checks against the maker. */
  @Post()
  @RequirePermission('view_dashboard_reports')
  async submit(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ) {
    const body = parseBody(approvalSubmitSchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'staff', id: staff.id }, key, endpoint: 'POST /v1/staff/approvals', request: body },
      async (trx) =>
        toHandlerResult(
          await this.approvals.request(
            trx,
            { id: staff.id, permissions: staff.permissions },
            { type: body.type, payload: body.payload as JsonValue },
            meta,
          ),
          201,
        ),
    );
    return sendIdempotent(reply, result);
  }

  @Post(':id/approve')
  @RequirePermission('second_approval_money_price')
  async approve(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ) {
    const id = parseBody(uuidParam, rawId);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'staff', id: staff.id }, key, endpoint: `POST /v1/staff/approvals/${id}/approve`, request: { id } },
      async (trx) =>
        toHandlerResult(await this.approvals.approve(trx, { id: staff.id, permissions: staff.permissions }, id, meta), 200),
    );
    return sendIdempotent(reply, result);
  }

  @Post(':id/reject')
  @RequirePermission('second_approval_money_price')
  async reject(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ) {
    const id = parseBody(uuidParam, rawId);
    const body = parseBody(approvalRejectSchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'staff', id: staff.id }, key, endpoint: `POST /v1/staff/approvals/${id}/reject`, request: { id, ...body } },
      async (trx) =>
        toHandlerResult(
          await this.approvals.reject(trx, { id: staff.id, permissions: staff.permissions }, id, body.reason, meta),
          200,
        ),
    );
    return sendIdempotent(reply, result);
  }
}
