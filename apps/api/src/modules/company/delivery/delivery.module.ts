import { Module } from '@nestjs/common';
import { CustomerAccessModule } from '../../customer-access/customer-access.module.js';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { DeliveryService } from './application/delivery.service.js';
import { DeliveriesController, StaffDeliveriesController } from './http/deliveries.controller.js';

/** Physical delivery (brief §12, Phase 6 slice b): customer booking and the staff hand-over. */
@Module({
  imports: [CustomerAccessModule, InventoryModule, LedgerModule, AuditModule, IdempotencyModule, IdentityModule, SettingsModule],
  controllers: [DeliveriesController, StaffDeliveriesController],
  providers: [DeliveryService],
  exports: [DeliveryService],
})
export class DeliveryModule {}
