import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { z } from 'zod';
import { ApiException, getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { AuditService } from '../../audit/audit.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../identity-access/http/auth.guards.js';
import { inboxMobileE164, STAGING_SMS_INBOX, type StagingSmsInbox } from '../staging-sms-inbox.js';

const query = z.object({ mobile: z.string().trim().max(32).optional() });

/**
 * STAGING ONLY: the one-time codes the staging SMS inbox "sent", for the General Manager
 * (`settings_staff`) to test customer login. 404 wherever the inbox is off (always in production).
 * Each read is audited (who looked, for which number); the codes themselves are never audited.
 */
@Controller('v1/staff/staging/sms-inbox')
@UseGuards(StaffGuard)
export class StagingSmsInboxController {
  constructor(
    @Inject(STAGING_SMS_INBOX) private readonly inbox: StagingSmsInbox | null,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('settings_staff')
  async list(@Req() req: AuthedRequest, @CurrentStaff() staff: StaffPrincipal, @Query() raw: unknown): Promise<JsonValue> {
    if (!this.inbox) throw new ApiException(404, ErrorCode.NOT_FOUND, 'The staging SMS inbox is not enabled here');
    const q = parseBody(query, raw);
    let mobile: string | undefined;
    if (q.mobile) {
      const normalised = inboxMobileE164(q.mobile);
      if (!normalised) throw new ApiException(422, ErrorCode.VALIDATION, 'mobile is not a valid mobile number');
      mobile = normalised;
    }
    const meta = getRequestMeta(req);
    await this.audit.append({
      actorType: 'staff',
      actorId: staff.id,
      action: 'staging.sms_inbox.viewed',
      entityType: 'staging_sms_inbox',
      after: { mobile: mobile ?? null },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return {
      retentionMinutes: Math.round(this.inbox.retentionMs / 60_000),
      messages: this.inbox.list(mobile).map((m) => ({ mobile: m.mobileE164, code: m.code, sentAt: m.sentAt.toISOString() })),
    };
  }
}
