import { Module } from '@nestjs/common';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { BankStatementService } from './application/bank-statement.service.js';
import { ReconciliationRunService } from './application/reconciliation-run.service.js';
import { StaffBankStatementsController } from './http/staff-bank-statements.controller.js';
import { StaffReconciliationController } from './http/staff-reconciliation.controller.js';

/**
 * Layer 6 control: bank statements v2 and matching (slice 3), business days and nightly
 * reconciliation (slice 4a). Day close and corrections follow in slice 4b.
 */
@Module({
  imports: [CustomerAccessModule, AuditModule, IdempotencyModule, IdentityModule, SettingsModule],
  controllers: [StaffBankStatementsController, StaffReconciliationController],
  providers: [BankStatementService, ReconciliationRunService],
  exports: [BankStatementService, ReconciliationRunService],
})
export class ReconciliationModule {}
