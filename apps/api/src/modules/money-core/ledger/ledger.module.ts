import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { LedgerService } from './application/ledger.service.js';
import { ReverseJournalHandler } from './application/reverse-journal.handler.js';
import { LedgerRepository } from './infra/ledger.repository.js';

@Module({
  imports: [ApprovalsModule],
  providers: [LedgerRepository, LedgerService],
  exports: [LedgerService],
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
