import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { TreasuryTransferHandler } from './application/treasury-transfer.handler.js';
import { TreasuryService } from './application/treasury.service.js';
import { StaffTreasuryController } from './http/staff-treasury.controller.js';

/** Layer 6 control: segregation of customer funds and treasury transfers (Phase 5 slice 1). */
@Module({
  imports: [LedgerModule, ApprovalsModule, AuditModule, IdempotencyModule, IdentityModule, OutboxModule],
  controllers: [StaffTreasuryController],
  providers: [TreasuryService],
  exports: [TreasuryService],
})
export class TreasuryModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
  ) {}

  onModuleInit(): void {
    this.registry.register('TREASURY_TRANSFER', new TreasuryTransferHandler(this.treasury));
  }
}
