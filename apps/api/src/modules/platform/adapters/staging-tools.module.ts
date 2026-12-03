import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity-access/identity.module.js';
import { StagingSmsInboxController } from './http/staging-sms-inbox.controller.js';

/**
 * HTTP-only tools for a staging environment (API only, never the worker). Every route answers 404
 * unless the corresponding staging switch is on, which production refuses at start-up.
 */
@Module({
  imports: [AuditModule, IdentityModule],
  controllers: [StagingSmsInboxController],
})
export class StagingToolsModule {}
