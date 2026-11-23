import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { ApprovalHandlerRegistry } from '../../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../../platform/approvals/approvals.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { CounterpartiesModule } from '../counterparties/counterparties.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { HedgeDiscrepancySettleHandler } from './application/hedge-discrepancy.handler.js';
import { HedgeService } from './application/hedge.service.js';
import { ProposalService } from './application/proposal.service.js';
import { StaffHedgingController } from './http/staff-hedging.controller.js';

/** Layer 5 company: hedge trades, cash / gold legs, allocations and the split proposal (Phase 4 slices 3–4). */
@Module({
  imports: [LedgerModule, AuditModule, ApprovalsModule, IdempotencyModule, IdentityModule, SettingsModule, CounterpartiesModule, InventoryModule],
  controllers: [StaffHedgingController],
  providers: [HedgeService, ProposalService],
  exports: [HedgeService],
})
export class HedgingModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(HedgeService) private readonly hedges: HedgeService,
  ) {}

  onModuleInit(): void {
    this.registry.register('HEDGE_DISCREPANCY_SETTLE', new HedgeDiscrepancySettleHandler(this.hedges));
  }
}
