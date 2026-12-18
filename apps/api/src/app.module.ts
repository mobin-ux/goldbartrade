import { Module } from '@nestjs/common';
import { DatabaseModule } from './db/database.module.js';
import { CounterpartiesModule } from './modules/company/counterparties/counterparties.module.js';
import { HedgingModule } from './modules/company/hedging/hedging.module.js';
import { InventoryModule } from './modules/company/inventory/inventory.module.js';
import { DeliveryModule } from './modules/company/delivery/delivery.module.js';
import { CompanyRiskModule } from './modules/company/risk/company-risk.module.js';
import { DashboardModule } from './modules/control/dashboard/dashboard.module.js';
import { BroadcastModule } from './modules/control/broadcast/broadcast.module.js';
import { SupportModule } from './modules/control/support/support.module.js';
import { AccountingReportingModule } from './modules/control/accounting-reporting/accounting-reporting.module.js';
import { ReconciliationModule } from './modules/control/reconciliation/reconciliation.module.js';
import { TreasuryModule } from './modules/control/treasury/treasury.module.js';
import { CustomerAccessModule } from './modules/customer-access/customer-access.module.js';
import { LedgerModule } from './modules/money-core/ledger/ledger.module.js';
import { PricingModule } from './modules/money-core/pricing/pricing.module.js';
import { MarketCalendarModule } from './modules/trading/market-calendar/market-calendar.module.js';
import { DeskModule } from './modules/trading/desk/desk.module.js';
import { OmsModule } from './modules/trading/oms/oms.module.js';
import { QuotesModule } from './modules/trading/quotes/quotes.module.js';
import { RealtimeModule } from './modules/trading/realtime/realtime.module.js';
import { AdaptersModule } from './modules/platform/adapters/adapters.module.js';
import { StagingToolsModule } from './modules/platform/adapters/staging-tools.module.js';
import { ApprovalsModule } from './modules/platform/approvals/approvals.module.js';
import { AuditModule } from './modules/platform/audit/audit.module.js';
import { HealthModule } from './modules/platform/health/health.module.js';
import { IdempotencyModule } from './modules/platform/idempotency/idempotency.module.js';
import { IdentityModule } from './modules/platform/identity-access/identity.module.js';
import { OutboxDispatchModule } from './modules/platform/outbox/outbox-dispatch.module.js';
import { OutboxModule } from './modules/platform/outbox/outbox.module.js';
import { SettingsModule } from './modules/platform/settings/settings.module.js';
import { StaffApiModule } from './modules/platform/staff-api/staff-api.module.js';

@Module({
  imports: [
    DatabaseModule,
    AdaptersModule,
    HealthModule,
    AuditModule,
    OutboxModule,
    OutboxDispatchModule,
    IdempotencyModule,
    ApprovalsModule,
    SettingsModule,
    IdentityModule,
    StaffApiModule,
    LedgerModule,
    CustomerAccessModule,
    PricingModule,
    MarketCalendarModule,
    QuotesModule,
    OmsModule,
    DeskModule,
    RealtimeModule,
    InventoryModule,
    DeliveryModule,
    CounterpartiesModule,
    HedgingModule,
    CompanyRiskModule,
    TreasuryModule,
    ReconciliationModule,
    AccountingReportingModule,
    DashboardModule,
    SupportModule,
    BroadcastModule,
    StagingToolsModule,
  ],
})
export class AppModule {}
