import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { customerStatusChangeSchema, customerTradeWatchSchema, ErrorCode, KYC_REQUEST_STATES, kycDecisionSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import { CustomerAuthService } from '../../../platform/identity-access/application/customer-auth.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { okResult, refusal } from '../../common/results.js';
import { CustomerDirectoryService } from '../application/customer-directory.service.js';
import { CustomerWatchService } from '../application/customer-watch.service.js';
import { KycService } from '../application/kyc.service.js';

const kycListQuery = z.object({ state: z.enum(KYC_REQUEST_STATES).optional() });
const customerListQuery = z.object({
  q: z.string().max(64).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const DECISIONS = { approve: 'approve', reject: 'reject', 'request-correction': 'requestCorrection' } as const;

@Controller('v1/staff/kyc')
@UseGuards(StaffGuard)
export class StaffKycController {
  constructor(
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('kyc_review')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(kycListQuery, raw);
    return { requests: await this.kyc.staffList(q.state) };
  }

  @Post(':id/:decision')
  @RequirePermission('kyc_review')
  async decide(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Param('decision') decision: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const event = DECISIONS[decision as keyof typeof DECISIONS];
    if (!event) throw notFound('Decision');
    const body = parseBody(kycDecisionSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/kyc/${id}/${decision}`, request: { id, ...body } },
      (trx) => this.kyc.staffDecide(trx, { id: staff.id, permissions: staff.permissions }, id, event, body.reason, meta),
    );
  }
}

@Controller('v1/staff/customers')
@UseGuards(StaffGuard)
export class StaffCustomersController {
  constructor(
    @Inject(CustomerDirectoryService) private readonly directory: CustomerDirectoryService,
    @Inject(CustomerAuthService) private readonly customers: CustomerAuthService,
    @Inject(CustomerWatchService) private readonly watch: CustomerWatchService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(customerListQuery, raw);
    return { customers: await this.directory.list(q) };
  }

  @Get(':id')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const detail = await this.directory.detail(parseId(rawId));
    if (!detail) throw notFound('Customer');
    return detail;
  }

  @Post(':id/status')
  @RequirePermission('manage_block_customers')
  async setStatus(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(customerStatusChangeSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/status`, request: { id, ...body } },
      async (trx) => {
        const changed = await this.customers.setStatus(trx, { customerId: id, status: body.status, staffId: staff.id, reason: body.reason }, meta);
        return changed ? okResult(200, { status: changed.after }) : refusal(404, ErrorCode.NOT_FOUND, 'Customer not found');
      },
    );
  }

  /** Trade watch list: a watched customer's orders always go to the desk. */
  @Post(':id/watch')
  @RequirePermission('manage_block_customers')
  async setWatch(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(customerTradeWatchSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/watch`, request: { id, ...body } },
      async (trx) => {
        const ok = await this.watch.set(trx, { customerId: id, watched: body.watched, reason: body.reason ?? null, staffId: staff.id }, meta);
        return ok ? okResult(200, { watched: body.watched }) : refusal(404, ErrorCode.NOT_FOUND, 'Customer not found');
      },
    );
  }
}
