import { Module } from '@nestjs/common';
import { DatabaseModule } from '../db/database.module.js';
import { CounterpartiesModule } from '../modules/company/counterparties/counterparties.module.js';
import { BroadcastModule } from '../modules/control/broadcast/broadcast.module.js';
import { AccountingReportingModule } from '../modules/control/accounting-reporting/accounting-reporting.module.js';
import { ReconciliationModule } from '../modules/control/reconciliation/reconciliation.module.js';
import { HedgingModule } from '../modules/company/hedging/hedging.module.js';
import { InventoryModule } from '../modules/company/inventory/inventory.module.js';
import { CompanyRiskModule } from '../modules/company/risk/company-risk.module.js';
import { CustomerAccessModule } from '../modules/customer-access/customer-access.module.js';
import { LedgerModule } from '../modules/money-core/ledger/ledger.module.js';
import { PricingModule } from '../modules/money-core/pricing/pricing.module.js';
import { AdaptersModule } from '../modules/platform/adapters/adapters.module.js';
import { ApprovalsModule } from '../modules/platform/approvals/approvals.module.js';
import { AuditModule } from '../modules/platform/audit/audit.module.js';
import { IdempotencyModule } from '../modules/platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../modules/platform/identity-access/identity.module.js';
import { OutboxDispatchModule } from '../modules/platform/outbox/outbox-dispatch.module.js';
import { OutboxModule } from '../modules/platform/outbox/outbox.module.js';
import { SettingsModule } from '../modules/platform/settings/settings.module.js';
import { DeskModule } from '../modules/trading/desk/desk.module.js';
import { MarketCalendarModule } from '../modules/trading/market-calendar/market-calendar.module.js';
import { OmsModule } from '../modules/trading/oms/oms.module.js';
import { QuotesModule } from '../modules/trading/quotes/quotes.module.js';
import { WorkerJobsService } from './worker-jobs.service.js';
import { WorkerLoopsService } from './worker-loops.service.js';

/**
 * Worker composition root (brief §5: same codebase, worker entry point). The same modules as
 * `AppModule`, so jobs run the very same use cases and ledger code, minus the HTTP-only ones
 * (health, staff platform API, realtime/SSE). Booted with `createApplicationContext`, so no
 * route is ever served from the worker.
 */
@Module({
  imports: [
    DatabaseModule,
    AdaptersModule,
    AuditModule,
    OutboxModule,
    OutboxDispatchModule,
    IdempotencyModule,
    ApprovalsModule,
    SettingsModule,
    IdentityModule,
    LedgerModule,
    CustomerAccessModule,
    PricingModule,
    MarketCalendarModule,
    QuotesModule,
    OmsModule,
    DeskModule,
    InventoryModule,
    CounterpartiesModule,
    HedgingModule,
    CompanyRiskModule,
    ReconciliationModule,
    AccountingReportingModule,
    BroadcastModule,
  ],
  providers: [WorkerLoopsService, WorkerJobsService],
})
export class WorkerModule {}
