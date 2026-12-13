import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { IdentityModule } from '../identity-access/identity.module.js';
import { AdminSettingsService } from '../settings/admin-settings.service.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ApprovalsController } from './http/approvals.controller.js';
import { AuditController, SettingsController } from './http/audit-settings.controller.js';

/** HTTP surface for staff-only platform endpoints (approvals, audit, settings). */
@Module({
  imports: [IdentityModule, ApprovalsModule, AuditModule, SettingsModule, IdempotencyModule],
  controllers: [ApprovalsController, AuditController, SettingsController],
  providers: [AdminSettingsService],
})
export class StaffApiModule {}
