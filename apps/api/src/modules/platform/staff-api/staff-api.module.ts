import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHandlerRegistry } from '../approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../approvals/approvals.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { IdentityModule } from '../identity-access/identity.module.js';
import { AdminSettingsService } from '../settings/admin-settings.service.js';
import { SettingsModule } from '../settings/settings.module.js';
import { StaffAdminService } from './application/staff-admin.service.js';
import { TwoPersonRuleService } from './application/two-person-rule.service.js';
import { ChangeStaffRoleHandler, CreateStaffHandler, ResetStaff2faHandler } from './application/staff-approval.handlers.js';
import { ApprovalsController } from './http/approvals.controller.js';
import { AuditController, SettingsController } from './http/audit-settings.controller.js';
import { StaffController } from './http/staff.controller.js';

/** HTTP surface for staff-only platform endpoints (approvals, audit, settings, staff). */
@Module({
  imports: [IdentityModule, ApprovalsModule, AuditModule, SettingsModule, IdempotencyModule],
  controllers: [ApprovalsController, AuditController, SettingsController, StaffController],
  providers: [AdminSettingsService, StaffAdminService, TwoPersonRuleService],
})
export class StaffApiModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(StaffAdminService) private readonly staffAdmin: StaffAdminService,
  ) {}

  onModuleInit(): void {
    this.registry.register('CREATE_STAFF', new CreateStaffHandler(this.staffAdmin));
    this.registry.register('CHANGE_STAFF_ROLE', new ChangeStaffRoleHandler(this.staffAdmin));
    this.registry.register('RESET_STAFF_2FA', new ResetStaff2faHandler(this.staffAdmin));
  }
}
