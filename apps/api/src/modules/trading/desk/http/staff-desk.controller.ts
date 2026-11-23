import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { deskHandoverSchema, deskRejectSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, idempotentWithPrepare, parseId } from '../../../customer-access/common/http-helpers.js';
import { IdempotencyService, type HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { DeskService, type DeskStaff } from '../application/desk.service.js';

const actorOf = (s: StaffPrincipal): DeskStaff => ({ id: s.id, roleCode: s.roleCode, permissions: s.permissions });

@Controller('v1/staff/desk')
@UseGuards(StaffGuard)
export class StaffDeskController {
  constructor(
    @Inject(DeskService) private readonly desk: DeskService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('decide_orders')
  async queue(): Promise<JsonValue> {
    return { desk: await this.desk.queue() };
  }

  private call(req: AuthedRequest, reply: FastifyReply, staff: StaffPrincipal, action: string, id: string, request: Record<string, JsonValue>) {
    return { idempotency: this.idempotency, req, reply, actor: { type: 'staff' as const, id: staff.id }, endpoint: `POST /v1/staff/desk/${id}/${action}`, request: { id, ...request } };
  }

  private run(
    req: AuthedRequest,
    reply: FastifyReply,
    staff: StaffPrincipal,
    action: string,
    id: string,
    request: Record<string, JsonValue>,
    handler: (trx: Db) => Promise<HandlerResult>,
  ): Promise<JsonValue> {
    return idempotent(this.call(req, reply, staff, action, id, request), handler);
  }

  @Post(':id/claim')
  @RequirePermission('decide_orders')
  async claim(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'claim', id, {}, (trx) => this.desk.claim(trx, actorOf(staff), id, meta));
  }

  @Post(':id/release')
  @RequirePermission('decide_orders')
  async release(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'release', id, {}, (trx) => this.desk.release(trx, actorOf(staff), id, meta));
  }

  @Post(':id/handover')
  @RequirePermission('decide_orders')
  async handover(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(deskHandoverSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'handover', id, body, (trx) => this.desk.handover(trx, actorOf(staff), id, body.toStaffId, meta));
  }

  /** The supervisory check (P3-8) runs before the transaction; a stored outcome replays without it. */
  @Post(':id/approve')
  @RequirePermission('decide_orders')
  async approve(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      this.call(req, reply, staff, 'approve', id, {}),
      () => this.desk.prepareApprove(id),
      (trx, supervision) => this.desk.approve(trx, actorOf(staff), id, meta, supervision),
    );
  }

  @Post(':id/reject')
  @RequirePermission('decide_orders')
  async reject(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(deskRejectSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'reject', id, { reason: body.reason, note: body.note ?? null }, (trx) =>
      this.desk.reject(trx, actorOf(staff), id, body.reason, body.note ?? null, meta),
    );
  }
}
