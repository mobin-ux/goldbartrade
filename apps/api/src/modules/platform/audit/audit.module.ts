import { Module } from '@nestjs/common';
import { AuditViewService } from './audit-view.service.js';
import { AuditService } from './audit.service.js';

@Module({
  providers: [AuditService, AuditViewService],
  exports: [AuditService, AuditViewService],
})
export class AuditModule {}
