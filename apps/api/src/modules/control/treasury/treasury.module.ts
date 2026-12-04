import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { CapitalMovementHandler, RecordExpenseHandler } from './application/expense.handlers.js';
import { ExpenseService } from './application/expense.service.js';
import { TreasuryTransferHandler } from './application/treasury-transfer.handler.js';
import { TreasuryPolicyService } from './application/treasury-policy.service.js';
import { TreasuryService } from './application/treasury.service.js';
import { StaffExpensesController } from './http/staff-expenses.controller.js';
import { StaffTreasuryController } from './http/staff-treasury.controller.js';

/** Layer 6 control: segregation of customer funds, treasury transfers (slice 1), expenses and capital (slice 2), treasury policies (slice 5c). */
@Module({
  imports: [LedgerModule, ApprovalsModule, AuditModule, IdempotencyModule, IdentityModule, OutboxModule, SettingsModule],
  controllers: [StaffTreasuryController, StaffExpensesController],
  providers: [TreasuryService, ExpenseService, TreasuryPolicyService],
  exports: [TreasuryService, ExpenseService],
})
export class TreasuryModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
    @Inject(ExpenseService) private readonly expenses: ExpenseService,
  ) {}

  onModuleInit(): void {
    this.registry.register('TREASURY_TRANSFER', new TreasuryTransferHandler(this.treasury));
    this.registry.register('RECORD_EXPENSE', new RecordExpenseHandler(this.expenses));
    this.registry.register('CAPITAL_MOVEMENT', new CapitalMovementHandler(this.expenses));
  }
}
