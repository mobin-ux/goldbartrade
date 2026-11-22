import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHandlerRegistry } from '../approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../approvals/approvals.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SettingsService } from './settings.service.js';
import { UpdateSettingMoneyHandler } from './update-setting.handler.js';

@Module({
  imports: [AuditModule, ApprovalsModule],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.registry.register('UPDATE_SETTING_MONEY', new UpdateSettingMoneyHandler(this.settings));
  }
}
