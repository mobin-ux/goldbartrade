import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { AuditService } from '../../audit/audit.service.js';
import { RequirePermission, StaffGuard } from '../../identity-access/http/auth.guards.js';
import { SettingsService } from '../../settings/settings.service.js';

const auditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  beforeSeq: z
    .string()
    .regex(/^[0-9]+$/)
    .optional(),
  actorId: z.string().uuid().optional(),
  action: z.string().min(1).max(128).optional(),
});

/** Audit read access: every role holding `view_dashboard_reports` (OPEN P1-2 default). */
@Controller('v1/staff/audit')
@UseGuards(StaffGuard)
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() rawQuery: unknown): Promise<{ events: JsonValue[] }> {
    const q = parseBody(auditQuery, rawQuery);
    const rows = await this.audit.list({
      ...(q.limit !== undefined ? { limit: q.limit } : {}),
      ...(q.beforeSeq !== undefined ? { beforeSeq: BigInt(q.beforeSeq) } : {}),
      ...(q.actorId !== undefined ? { actorId: q.actorId } : {}),
      ...(q.action !== undefined ? { action: q.action } : {}),
    });
    return {
      events: rows.map((r) => ({
        seq: r.seq.toString(),
        actorType: r.actorType,
        actorId: r.actorId,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        before: r.before,
        after: r.after,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
}

@Controller('v1/staff/settings')
@UseGuards(StaffGuard)
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  /** Effective values (changes to money/price settings go through /v1/staff/approvals). */
  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(): Promise<{ settings: JsonValue[] }> {
    const rows = await this.settings.listEffective();
    return {
      settings: rows.map((s) => ({
        key: s.key,
        value: s.value,
        valueType: s.valueType,
        affectsMoney: s.affectsMoney,
        effectiveFrom: s.effectiveFrom.toISOString(),
      })),
    };
  }
}
