import { Module } from '@nestjs/common';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { InventoryService } from './application/inventory.service.js';
import { SafeAccessService } from './application/safe-access.service.js';
import { TreasuryService } from './application/treasury.service.js';
import { VaultCountService } from './application/vault-count.service.js';
import { StaffInventoryController, StaffSafeController, StaffTreasuryController, StaffVaultCountsController } from './http/staff-treasury.controller.js';

/** Layer 5 company: piece inventory, dual-control safe, daily count and the treasury read model (Phase 4 slice 1). */
@Module({
  imports: [LedgerModule, AuditModule, IdempotencyModule, IdentityModule, SettingsModule],
  controllers: [
    StaffTreasuryController,
    StaffInventoryController,
    StaffSafeController,
    StaffVaultCountsController,
  ],
  providers: [SafeAccessService, InventoryService, VaultCountService, TreasuryService],
  exports: [InventoryService, SafeAccessService, VaultCountService, TreasuryService],
})
export class InventoryModule {}
