import { Body, Controller, Get, Header, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { staffOrderListQuerySchema, staffOrderNoteSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { StaffOrdersService } from '../application/staff-orders.service.js';

/** AdminOrders / AdminOrderDetail: read-only, server-side filtered and paginated. */
@Controller('v1/staff/orders')
@UseGuards(StaffGuard)
export class StaffOrdersController {
  constructor(
    @Inject(StaffOrdersService) private readonly orders: StaffOrdersService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    return this.orders.list(parseBody(staffOrderListQuerySchema, raw));
  }

  @Get('export.csv')
  @RequirePermission('view_dashboard_reports')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="orders.csv"')
  async exportCsv(@Query() raw: unknown): Promise<string> {
    return this.orders.exportCsv(parseBody(staffOrderListQuerySchema, raw));
  }

  @Get(':id')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const detail = await this.orders.detail(parseId(rawId));
    if (!detail) throw notFound('Order');
    return detail;
  }

  /** An internal note on the order (desk staff); stored as an append-only order event. */
  @Post(':id/notes')
  @RequirePermission('decide_orders')
  async addNote(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffOrderNoteSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/orders/${id}/notes`, request: { id, ...body } },
      (trx) => this.orders.addNote(trx, staff.id, id, body.text, meta),
    );
  }
}
