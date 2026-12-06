import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { JsonValue } from '../../../../db/types.js';
import type { StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffAuthenticated, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { DashboardService } from '../application/dashboard.service.js';

@Controller('v1/staff/dashboard')
@UseGuards(StaffGuard)
export class StaffDashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async view(): Promise<JsonValue> {
    return { dashboard: await this.dashboard.view() };
  }

  /** The admin shell's side menu counts, market pill and price ticker; any signed-in staff. */
  @Get('shell')
  @StaffAuthenticated()
  async shell(@CurrentStaff() staff: StaffPrincipal): Promise<JsonValue> {
    return { shell: await this.dashboard.shell(staff) };
  }
}
