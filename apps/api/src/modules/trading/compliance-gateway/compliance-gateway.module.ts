import { Module } from '@nestjs/common';
import { SettingsModule } from '../../platform/settings/settings.module.js';
import { SupervisoryGateway } from './application/supervisory.gateway.js';

/** Layer 4 trading: supervisory reporting behind its adapter port (P3-8). */
@Module({
  imports: [SettingsModule],
  providers: [SupervisoryGateway],
  exports: [SupervisoryGateway],
})
export class ComplianceGatewayModule {}
