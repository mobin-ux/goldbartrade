import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { LedgerVerificationService } from './application/ledger-verification.service.js';
import { LedgerService } from './application/ledger.service.js';
import { ReverseJournalHandler } from './application/reverse-journal.handler.js';
import { StaffLedgerController } from './http/staff-ledger.controller.js';
import { LedgerRepository } from './infra/ledger.repository.js';

@Module({
  imports: [ApprovalsModule, AuditModule, IdempotencyModule, IdentityModule],
  controllers: [StaffLedgerController],
  providers: [LedgerRepository, LedgerService, LedgerVerificationService],
  exports: [LedgerService, LedgerVerificationService],
})
export class LedgerModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  onModuleInit(): void {
    this.registry.register('REVERSE_JOURNAL', new ReverseJournalHandler(this.ledger));
  }
}
