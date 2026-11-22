import { Module } from '@nestjs/common';
import { DatabaseModule } from './db/database.module.js';
import { CustomerAccessModule } from './modules/customer-access/customer-access.module.js';
import { LedgerModule } from './modules/money-core/ledger/ledger.module.js';
import { AdaptersModule } from './modules/platform/adapters/adapters.module.js';
import { ApprovalsModule } from './modules/platform/approvals/approvals.module.js';
import { AuditModule } from './modules/platform/audit/audit.module.js';
import { HealthModule } from './modules/platform/health/health.module.js';
import { IdempotencyModule } from './modules/platform/idempotency/idempotency.module.js';
import { IdentityModule } from './modules/platform/identity-access/identity.module.js';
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
    IdempotencyModule,
    ApprovalsModule,
    SettingsModule,
    IdentityModule,
    StaffApiModule,
    LedgerModule,
    CustomerAccessModule,
  ],
})
export class AppModule {}
