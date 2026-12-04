import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { MarketCalendarModule } from '../market-calendar/market-calendar.module.js';
import { OmsModule } from '../oms/oms.module.js';
import { DeskService } from './application/desk.service.js';
import { OrderExpiryService } from './application/order-expiry.service.js';
import { StaffDeskController } from './http/staff-desk.controller.js';

/** Layer 4 trading: desk claim/approve/reject/handover, the review-deadline sweep use case (run by the worker) (the dashboard moved to control/dashboard in Phase 5). */
@Module({
  imports: [OmsModule, MarketCalendarModule, SettingsModule, IdempotencyModule, IdentityModule],
  controllers: [StaffDeskController],
  providers: [DeskService, OrderExpiryService],
  exports: [DeskService, OrderExpiryService],
})
export class DeskModule {}
