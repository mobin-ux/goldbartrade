import { Module } from '@nestjs/common';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { SupportService } from './application/support.service.js';
import { StaffSupportController, SupportInfoController, SupportTicketsController } from './http/support.controller.js';

/** Support tickets (brief §6 Control, Phase 6 slice d): Support.dc.html and AdminSupport.dc.html. */
@Module({
  imports: [CustomerAccessModule, AuditModule, IdempotencyModule, IdentityModule, SettingsModule],
  controllers: [SupportInfoController, SupportTicketsController, StaffSupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
