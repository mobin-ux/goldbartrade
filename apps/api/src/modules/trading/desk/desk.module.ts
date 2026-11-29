import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { MarketCalendarModule } from '../market-calendar/market-calendar.module.js';
import { OmsModule } from '../oms/oms.module.js';
import { DashboardService } from './application/dashboard.service.js';
import { DeskService } from './application/desk.service.js';
import { OrderExpiryService } from './application/order-expiry.service.js';
import { StaffDashboardController } from './http/staff-dashboard.controller.js';
import { StaffDeskController } from './http/staff-desk.controller.js';

/** Layer 4 trading: desk claim/approve/reject/handover, the review-deadline sweep use case (run by the worker) and the dashboard. */
@Module({
  imports: [OmsModule, MarketCalendarModule, SettingsModule, IdempotencyModule, IdentityModule],
  controllers: [StaffDeskController, StaffDashboardController],
  providers: [DeskService, OrderExpiryService, DashboardService],
  exports: [DeskService, OrderExpiryService],
})
export class DeskModule {}
