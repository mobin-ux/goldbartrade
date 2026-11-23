import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  counterpartyCreateSchema,
  counterpartyCreditRequestSchema,
  counterpartyListQuerySchema,
  counterpartySuspendRequestSchema,
  counterpartyUpdateSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { notFound, parseId } from '../../../customer-access/common/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { actorOf, runIdempotent } from '../../inventory/http/idempotent-staff.js';
import { CounterpartyService } from '../application/counterparty.service.js';

/** AdminCounterparties: read for any dashboard viewer; changes need `trade_counterparties`. */
@Controller('v1/staff/counterparties')
@UseGuards(StaffGuard)
export class StaffCounterpartiesController {
  constructor(
    @Inject(CounterpartyService) private readonly counterparties: CounterpartyService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(counterpartyListQuerySchema, raw);
    return { counterparties: await this.counterparties.list(q) };
  }

  @Get(':id')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const cp = await this.counterparties.detail(parseId(rawId));
    if (!cp) throw notFound('Counterparty');
    return { counterparty: cp };
  }

  @Post()
  @RequirePermission('trade_counterparties')
  async create(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(counterpartyCreateSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, 'POST /v1/staff/counterparties', body as unknown as Record<string, JsonValue>, (trx) =>
      this.counterparties.create(trx, actorOf(staff), body, meta),
    );
  }

  @Patch(':id')
  @RequirePermission('trade_counterparties')
  async update(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(counterpartyUpdateSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `PATCH /v1/staff/counterparties/${id}`, { id, ...(body as unknown as Record<string, JsonValue>) }, (trx) =>
      this.counterparties.update(trx, actorOf(staff), id, body, meta),
    );
  }

  @Post(':id/credit')
  @RequirePermission('trade_counterparties')
  async credit(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(counterpartyCreditRequestSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/counterparties/${id}/credit`, { id, ...body }, (trx) =>
      this.counterparties.requestCredit(trx, actorOf(staff), id, body, meta),
    );
  }

  @Post(':id/suspend')
  @RequirePermission('trade_counterparties')
  async suspend(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(counterpartySuspendRequestSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/counterparties/${id}/suspend`, { id, ...body }, (trx) =>
      this.counterparties.requestSuspension(trx, actorOf(staff), id, true, body.reason, meta),
    );
  }

  @Post(':id/reactivate')
  @RequirePermission('trade_counterparties')
  async reactivate(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(counterpartySuspendRequestSchema, raw);
    const meta = getRequestMeta(req);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/counterparties/${id}/reactivate`, { id, ...body }, (trx) =>
      this.counterparties.requestSuspension(trx, actorOf(staff), id, false, body.reason, meta),
    );
  }

  @Post(':id/score/refresh')
  @RequirePermission('trade_counterparties')
  async refreshScore(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    return runIdempotent(this.idempotency, req, reply, staff, `POST /v1/staff/counterparties/${id}/score/refresh`, { id }, (trx) => this.counterparties.refreshScoreCommand(trx, id));
  }
}
