import { Controller, Get, Header, Inject, Param, Query, UseGuards } from '@nestjs/common';
import { staffOrderListQuerySchema } from '@sharghi/contracts';
import { parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { notFound, parseId } from '../../../customer-access/common/http-helpers.js';
import { RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { StaffOrdersService } from '../application/staff-orders.service.js';

/** AdminOrders / AdminOrderDetail: read-only, server-side filtered and paginated. */
@Controller('v1/staff/orders')
@UseGuards(StaffGuard)
export class StaffOrdersController {
  constructor(@Inject(StaffOrdersService) private readonly orders: StaffOrdersService) {}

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
}
