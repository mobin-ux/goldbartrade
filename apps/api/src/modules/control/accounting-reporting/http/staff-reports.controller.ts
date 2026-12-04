import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { reportQuerySchema } from '@sharghi/contracts';
import { parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { ReportsService } from '../application/reports.service.js';

/** AdminReports analytics (P5-31): read-only, for dashboard viewers; `?from&to` are Tehran dates. */
@Controller('v1/staff/reports')
@UseGuards(StaffGuard)
export class StaffReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @Get('volume')
  @RequirePermission('view_dashboard_reports')
  async volume(@Query() raw: unknown): Promise<JsonValue> {
    return { volume: await this.reports.volume(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  @Get('rejections')
  @RequirePermission('view_dashboard_reports')
  async rejections(@Query() raw: unknown): Promise<JsonValue> {
    return { rejections: await this.reports.rejections(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  @Get('top-customers')
  @RequirePermission('view_dashboard_reports')
  async topCustomers(@Query() raw: unknown): Promise<JsonValue> {
    return { topCustomers: await this.reports.topCustomers(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  @Get('customer-growth')
  @RequirePermission('view_dashboard_reports')
  async customerGrowth(@Query() raw: unknown): Promise<JsonValue> {
    return { customerGrowth: await this.reports.customerGrowth(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }
}
