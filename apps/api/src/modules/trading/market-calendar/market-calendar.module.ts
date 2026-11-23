import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { MarketService } from './application/market.service.js';
import { CustomerMarketController } from './http/customer-market.controller.js';
import { StaffMarketController } from './http/staff-market.controller.js';

/** Layer 4 trading: market calendar, special days and kill switches (Phase 3). */
@Module({
  imports: [SettingsModule, AuditModule, IdempotencyModule, IdentityModule],
  controllers: [CustomerMarketController, StaffMarketController],
  providers: [MarketService],
  exports: [MarketService],
})
export class MarketCalendarModule {}
