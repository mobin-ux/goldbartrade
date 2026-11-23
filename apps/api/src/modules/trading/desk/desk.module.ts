import { Module } from '@nestjs/common';
import { HedgingModule } from '../../company/hedging/hedging.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { MarketCalendarModule } from '../market-calendar/market-calendar.module.js';
import { OmsModule } from '../oms/oms.module.js';
import { DashboardService } from './application/dashboard.service.js';
import { DeskService } from './application/desk.service.js';
import { OrderExpiryScheduler, OrderExpiryService } from './application/order-expiry.service.js';
import { StaffDashboardController } from './http/staff-dashboard.controller.js';
import { StaffDeskController } from './http/staff-desk.controller.js';

/** Layer 4 trading: desk claim/approve/reject/handover, the review-deadline sweeper and the dashboard. */
@Module({
  imports: [OmsModule, HedgingModule, MarketCalendarModule, SettingsModule, IdempotencyModule, IdentityModule],
  controllers: [StaffDeskController, StaffDashboardController],
  providers: [DeskService, OrderExpiryService, OrderExpiryScheduler, DashboardService],
  exports: [DeskService, OrderExpiryService],
})
export class DeskModule {}
