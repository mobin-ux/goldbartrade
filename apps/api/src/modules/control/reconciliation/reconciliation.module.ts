import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { BankStatementService } from './application/bank-statement.service.js';
import { CarryForwardCaseHandler, CloseBusinessDayHandler, CorrectingJournalHandler } from './application/case-resolution.handlers.js';
import { CaseResolutionService } from './application/case-resolution.service.js';
import { CounterpartyStatementService } from './application/counterparty-statement.service.js';
import { HandStatementService } from './application/hand-statement.service.js';
import { ReconciliationRunService } from './application/reconciliation-run.service.js';
import { StaffBankStatementsController } from './http/staff-bank-statements.controller.js';
import { StaffCounterpartyStatementsController } from './http/staff-counterparty-statements.controller.js';
import { StaffReconciliationController } from './http/staff-reconciliation.controller.js';

/**
 * Layer 6 control: bank statements v2 and matching (slice 3), business days and nightly
 * reconciliation (slice 4a), resolving cases and closing a day (slice 4b, ADR 0011), counterparty
 * statements (slice 4c).
 */
@Module({
  imports: [CustomerAccessModule, LedgerModule, ApprovalsModule, AuditModule, IdempotencyModule, IdentityModule, OutboxModule, SettingsModule],
  controllers: [StaffBankStatementsController, StaffReconciliationController, StaffCounterpartyStatementsController],
  providers: [BankStatementService, HandStatementService, ReconciliationRunService, CaseResolutionService, CounterpartyStatementService],
  exports: [BankStatementService, ReconciliationRunService],
})
export class ReconciliationModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(CaseResolutionService) private readonly cases: CaseResolutionService,
  ) {}

  onModuleInit(): void {
    this.registry.register('CORRECTING_JOURNAL', new CorrectingJournalHandler(this.cases));
    this.registry.register('CARRY_FORWARD_CASE', new CarryForwardCaseHandler(this.cases));
    this.registry.register('CLOSE_BUSINESS_DAY', new CloseBusinessDayHandler(this.cases));
  }
}
