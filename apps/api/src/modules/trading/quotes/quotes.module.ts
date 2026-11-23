import { Module } from '@nestjs/common';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { PricingModule } from '../../money-core/pricing/pricing.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { MarketCalendarModule } from '../market-calendar/market-calendar.module.js';
import { QuoteService } from './application/quote.service.js';
import { CustomerQuotesController } from './http/customer-quotes.controller.js';

/** Layer 4 trading: customer quotes (Phase 3 slice 2). `QuoteService` is consumed by OMS later. */
@Module({
  imports: [PricingModule, MarketCalendarModule, SettingsModule, IdempotencyModule, IdentityModule, CustomerAccessModule],
  controllers: [CustomerQuotesController],
  providers: [QuoteService],
  exports: [QuoteService],
})
export class QuotesModule {}
