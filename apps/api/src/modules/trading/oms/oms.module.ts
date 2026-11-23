import { Module } from '@nestjs/common';
import { HedgingModule } from '../../company/hedging/hedging.module.js';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { PricingModule } from '../../money-core/pricing/pricing.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { ComplianceGatewayModule } from '../compliance-gateway/compliance-gateway.module.js';
import { MarketCalendarModule } from '../market-calendar/market-calendar.module.js';
import { QuotesModule } from '../quotes/quotes.module.js';
import { OrderService } from './application/order.service.js';
import { StaffOrdersService } from './application/staff-orders.service.js';
import { CustomerOrdersController } from './http/customer-orders.controller.js';
import { StaffOrdersController } from './http/staff-orders.controller.js';

/** Layer 4 trading: order submit, holds, auto-approval and settlement (Phase 3 slice 3). */
@Module({
  imports: [
    QuotesModule,
    MarketCalendarModule,
    ComplianceGatewayModule,
    PricingModule,
    LedgerModule,
    CustomerAccessModule,
    SettingsModule,
    AuditModule,
    OutboxModule,
    IdempotencyModule,
    IdentityModule,
    HedgingModule,
  ],
  controllers: [CustomerOrdersController, StaffOrdersController],
  providers: [OrderService, StaffOrdersService],
  exports: [OrderService, StaffOrdersService, ComplianceGatewayModule],
})
export class OmsModule {}
