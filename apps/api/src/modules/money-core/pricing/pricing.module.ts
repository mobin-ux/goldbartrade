import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { AdaptersModule } from '../../platform/adapters/adapters.module.js';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { SettingsService } from '../../platform/settings/settings.service.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PriceFeedPoller } from './application/price-feed-poller.service.js';
import { PricingHistoryService } from './application/pricing-history.service.js';
import { PricingService } from './application/pricing.service.js';
import { SetManualPriceHandler } from './application/set-manual-price.handler.js';
import { UpdateSpreadFeeHandler } from './application/update-spread-fee.handler.js';
import { CustomerPricesController } from './http/customer-prices.controller.js';
import { StaffPricingController } from './http/staff-pricing.controller.js';

/** Money-core pricing: feed ticks, published prices, manual prices, sell capacity (Phase 3). */
@Module({
  imports: [ApprovalsModule, SettingsModule, LedgerModule, AdaptersModule, AuditModule, OutboxModule, IdempotencyModule, IdentityModule],
  controllers: [StaffPricingController, CustomerPricesController],
  providers: [PricingService, PricingHistoryService, PriceFeedPoller],
  exports: [PricingService, PriceFeedPoller],
})
export class PricingModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(PricingService) private readonly pricing: PricingService,
  ) {}

  onModuleInit(): void {
    this.registry.register('UPDATE_SPREAD_FEE', new UpdateSpreadFeeHandler(this.settings, this.pricing));
    this.registry.register('SET_MANUAL_PRICE', new SetManualPriceHandler(this.pricing));
  }
}
