import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { BroadcastService } from './application/broadcast.service.js';
import { CustomerBroadcastsController, StaffBroadcastsController } from './http/broadcast.controller.js';

/** Broadcasts (brief §6 Control, Phase 6 slice d): AdminBroadcast.dc.html and the home banner. */
@Module({
  imports: [AuditModule, IdempotencyModule, IdentityModule, SettingsModule],
  controllers: [CustomerBroadcastsController, StaffBroadcastsController],
  providers: [BroadcastService],
  exports: [BroadcastService],
})
export class BroadcastModule {}
