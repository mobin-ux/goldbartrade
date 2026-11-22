import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { ApprovalHandlerRegistry } from './application/approval-handler.registry.js';
import { ApprovalsService } from './application/approvals.service.js';

@Module({
  imports: [AuditModule, OutboxModule],
  providers: [ApprovalHandlerRegistry, ApprovalsService],
  exports: [ApprovalsService, ApprovalHandlerRegistry],
})
export class ApprovalsModule {}
