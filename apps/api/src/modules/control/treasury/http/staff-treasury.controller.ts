import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  treasuryPoliciesRequestSchema,
  treasuryTransferCancelSchema,
  treasuryTransferExecuteSchema,
  treasuryTransferListQuerySchema,
  treasuryTransferRequestSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { TreasuryPolicyService } from '../application/treasury-policy.service.js';
import { TreasuryService } from '../application/treasury.service.js';

/**
 * Segregation of customer funds (P5-1). Read for any dashboard viewer; requesting, executing and
 * cancelling transfers needs second-approval rights (finance or the general manager), and a
 * different person approves each request through `/v1/staff/approvals`.
 */
@Controller('v1/staff/treasury')
@UseGuards(StaffGuard)
export class StaffTreasuryController {
  constructor(
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(TreasuryPolicyService) private readonly policies: TreasuryPolicyService,
  ) {}

  /** Treasury policies (P5-30): read for dashboard viewers; a change needs a second approval. */
  @Get('policies')
  @RequirePermission('view_dashboard_reports')
  async policyView(): Promise<JsonValue> {
    return { policies: await this.policies.view() } as unknown as JsonValue;
  }

  @Post('policies')
  @RequirePermission('settings_staff')
  async policyChange(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(treasuryPoliciesRequestSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/treasury/policies', request: { ...body } }, (trx) =>
      this.policies.request(trx, staff, body, meta),
    );
  }

  @Get('segregation')
  @RequirePermission('view_dashboard_reports')
  async segregation(): Promise<JsonValue> {
    return { segregation: await this.treasury.segregation() } as unknown as JsonValue;
  }

  @Get('transfers')
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(treasuryTransferListQuerySchema, raw);
    return { transfers: await this.treasury.list({ state: q.state }) } as unknown as JsonValue;
  }

  @Post('transfers')
  @RequirePermission('second_approval_money_price')
  async request(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(treasuryTransferRequestSchema, raw);
    const meta = getRequestMeta(req);
    const request: Record<string, JsonValue> = { direction: body.direction, amountIrr: body.amountIrr };
    if (body.customerFundsAccountId) request.customerFundsAccountId = body.customerFundsAccountId;
    if (body.operatingAccountId) request.operatingAccountId = body.operatingAccountId;
    if (body.note) request.note = body.note;
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/treasury/transfers', request }, (trx) =>
      this.treasury.requestTransfer(trx, staff, body, meta),
    );
  }

  @Post('transfers/:id/execute')
  @RequirePermission('second_approval_money_price')
  async execute(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(treasuryTransferExecuteSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/treasury/transfers/${id}/execute`, request: { id, trackingNumber: body.trackingNumber } },
      (trx) => this.treasury.execute(trx, staff, id, body.trackingNumber, meta),
    );
  }

  @Post('transfers/:id/cancel')
  @RequirePermission('second_approval_money_price')
  async cancel(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(treasuryTransferCancelSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/treasury/transfers/${id}/cancel`, request: { id, reason: body.reason } },
      (trx) => this.treasury.cancel(trx, staff, id, body.reason, meta),
    );
  }
}
