import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  hedgeAllocateSchema,
  hedgeCashSettleSchema,
  hedgeGoldDeliverSchema,
  hedgeGoldReceiveSchema,
  hedgeProposalAcceptSchema,
  hedgeProposalRequestSchema,
  hedgeTradeCancelSchema,
  hedgeTradeCreateSchema,
  hedgeTradeListQuerySchema,
  hedgeUnallocateSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { notFound, parseId } from '../../../customer-access/common/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { actorOf, runIdempotent } from '../../inventory/http/idempotent-staff.js';
import { HedgeService } from '../application/hedge.service.js';
import { ProposalService } from '../application/proposal.service.js';

const asJson = (v: unknown): Record<string, JsonValue> => JSON.parse(JSON.stringify(v)) as Record<string, JsonValue>;

/** AdminHedge (Phase 4 slices 3–4). Every money / metal POST runs under `Idempotency-Key`. */
@Controller('v1/staff/hedging')
@UseGuards(StaffGuard)
export class StaffHedgingController {
  constructor(
    @Inject(HedgeService) private readonly hedges: HedgeService,
    @Inject(ProposalService) private readonly proposals: ProposalService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async overview(): Promise<JsonValue> {
    return { hedging: await this.hedges.overview() };
  }

  @Get('trades')
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    return this.hedges.list(parseBody(hedgeTradeListQuerySchema, raw));
  }

  @Get('trades/:id')
  @RequirePermission('view_dashboard_reports')
  async get(@Param('id') rawId: string): Promise<JsonValue> {
    const trade = await this.hedges.get(parseId(rawId));
    if (!trade) throw notFound('Hedge trade');
    return { trade };
  }

  @Post('trades')
  @RequirePermission('trade_counterparties')
  async create(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(hedgeTradeCreateSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, 'POST /v1/staff/hedging/trades', asJson(body), (trx) => this.hedges.create(trx, actorOf(staff), body, meta));
  }

  @Post('trades/:id/cash/:action')
  @RequirePermission('trade_counterparties')
  async cash(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Param('action') action: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    if (action !== 'pay' && action !== 'receive') throw notFound('Cash action');
    const body = parseBody(hedgeCashSettleSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/hedging/trades/${id}/cash/${action}`, asJson({ id, ...body }), (trx) =>
      this.hedges.settleCash(trx, actorOf(staff), id, action, body.bankReference ?? null, meta),
    );
  }

  @Post('trades/:id/gold/receive')
  @RequirePermission('open_safe')
  async receiveGold(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(hedgeGoldReceiveSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/hedging/trades/${id}/gold/receive`, asJson({ id, ...body }), (trx) =>
      this.hedges.receiveGold(trx, actorOf(staff), id, body, meta),
    );
  }

  @Post('trades/:id/gold/deliver')
  @RequirePermission('open_safe')
  async deliverGold(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(hedgeGoldDeliverSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/hedging/trades/${id}/gold/deliver`, asJson({ id, ...body }), (trx) =>
      this.hedges.deliverGold(trx, actorOf(staff), id, body, meta),
    );
  }

  @Post('trades/:id/cancel')
  @RequirePermission('second_approval_money_price')
  async cancel(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(hedgeTradeCancelSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/hedging/trades/${id}/cancel`, { id, ...body }, (trx) => this.hedges.cancel(trx, actorOf(staff), id, body.reason, meta));
  }

  @Post('trades/:id/allocations')
  @RequirePermission('trade_counterparties')
  async allocate(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(hedgeAllocateSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/hedging/trades/${id}/allocations`, asJson({ id, ...body }), (trx) =>
      this.hedges.allocate(trx, actorOf(staff), id, body.allocations, meta),
    );
  }

  @Post('trades/:id/allocations/:allocationId/release')
  @RequirePermission('trade_counterparties')
  async unallocate(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Param('allocationId') rawAllocationId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const allocationId = parseId(rawAllocationId);
    const body = parseBody(hedgeUnallocateSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/hedging/trades/${id}/allocations/${allocationId}/release`, asJson({ id, allocationId, ...body }), (trx) =>
      this.hedges.unallocate(trx, actorOf(staff), id, allocationId, body, meta),
    );
  }

  /** Read-only ranking of the desk's counterparty quotes (no state change, no idempotency key). */
  @Post('proposal')
  @HttpCode(200)
  @RequirePermission('trade_counterparties')
  async propose(@Body() raw: unknown): Promise<JsonValue> {
    return (await this.proposals.propose(parseBody(hedgeProposalRequestSchema, raw))).body;
  }

  @Post('proposal/accept')
  @RequirePermission('trade_counterparties')
  async accept(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(hedgeProposalAcceptSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, 'POST /v1/staff/hedging/proposal/accept', asJson(body), (trx) => this.proposals.accept(trx, actorOf(staff), body, meta));
  }
}
