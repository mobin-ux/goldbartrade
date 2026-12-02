import { Module } from '@nestjs/common';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { BankStatementService } from './application/bank-statement.service.js';
import { StaffBankStatementsController } from './http/staff-bank-statements.controller.js';

/** Layer 6 control: bank statements v2 and matching (Phase 5 slice 3); day close follows in slice 4. */
@Module({
  imports: [CustomerAccessModule, AuditModule, IdempotencyModule, IdentityModule],
  controllers: [StaffBankStatementsController],
  providers: [BankStatementService],
  exports: [BankStatementService],
})
export class ReconciliationModule {}
