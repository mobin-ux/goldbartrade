import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { SuspendCounterpartyHandler, UpdateCounterpartyCreditHandler } from './application/counterparty-approval.handlers.js';
import { CounterpartyService } from './application/counterparty.service.js';
import { StaffCounterpartiesController } from './http/staff-counterparties.controller.js';

/** Layer 5 company: counterparties, credit and suspension approvals, score (Phase 4 slice 2). */
@Module({
  imports: [ApprovalsModule, AuditModule, IdempotencyModule, IdentityModule, SettingsModule],
  controllers: [StaffCounterpartiesController],
  providers: [CounterpartyService],
  exports: [CounterpartyService],
})
export class CounterpartiesModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(CounterpartyService) private readonly counterparties: CounterpartyService,
  ) {}

  onModuleInit(): void {
    this.registry.register('SUSPEND_COUNTERPARTY', new SuspendCounterpartyHandler(this.counterparties));
    this.registry.register('UPDATE_COUNTERPARTY_CREDIT', new UpdateCounterpartyCreditHandler(this.counterparties));
  }
}
