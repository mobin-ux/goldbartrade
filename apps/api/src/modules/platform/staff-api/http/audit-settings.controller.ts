import { Body, Controller, Get, Inject, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { adminSettingsChangeSchema, staffAuditQuerySchema, twoPersonRuleChangeSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { AuditViewService } from '../../audit/audit-view.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../identity-access/http/auth.guards.js';
import { idempotent } from '../../idempotency/http-helpers.js';
import { IdempotencyService } from '../../idempotency/idempotency.service.js';
import { AdminSettingsService } from '../../settings/admin-settings.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { TwoPersonRuleService } from '../application/two-person-rule.service.js';

/** AdminAudit. Read access: every role holding `view_dashboard_reports` (OPEN P1-2 default). */
@Controller('v1/staff/audit')
@UseGuards(StaffGuard)
export class AuditController {
  constructor(@Inject(AuditViewService) private readonly view: AuditViewService) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() rawQuery: unknown): Promise<JsonValue> {
    return (await this.view.list(parseBody(staffAuditQuerySchema, rawQuery))) as unknown as JsonValue;
  }

  /** The filtered events as CSV (UTF-8 with BOM); the export is itself audited. */
  @Get('export.csv')
  @RequirePermission('view_dashboard_reports')
  async exportCsv(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Query() rawQuery: unknown,
  ): Promise<string> {
    const csv = await this.view.exportCsv(parseBody(staffAuditQuerySchema, rawQuery), staff.id, getRequestMeta(req));
    void reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="audit.csv"')
      .header('Cache-Control', 'no-store');
    return csv;
  }
}

@Controller('v1/staff/settings')
@UseGuards(StaffGuard)
export class SettingsController {
  constructor(
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AdminSettingsService) private readonly admin: AdminSettingsService,
    @Inject(TwoPersonRuleService) private readonly twoPerson: TwoPersonRuleService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  /** AdminSettings: the values the board edits, limits, fees and pending second approvals. */
  @Get('admin')
  @RequirePermission('view_dashboard_reports')
  async adminView(): Promise<{ settings: JsonValue }> {
    return { settings: (await this.admin.view()) as unknown as JsonValue };
  }

  /** Save from AdminSettings: money settings go to a second approval, the rest apply at once. */
  @Post('admin')
  @RequirePermission('settings_staff')
  async adminChange(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(adminSettingsChangeSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/settings/admin', request: body },
      (trx) => this.admin.change(trx, staff, body, meta),
    );
  }

  /** The two-person rule: on or off, since when and by whom (P1-15). */
  @Get('two-person')
  @RequirePermission('view_dashboard_reports')
  async twoPersonView(@CurrentStaff() staff: StaffPrincipal): Promise<{ twoPerson: JsonValue }> {
    return { twoPerson: { ...(await this.twoPerson.view(staff)) } };
  }

  /** The general manager's switch. The authenticator code is never stored with the idempotency key. */
  @Post('two-person')
  @RequirePermission('settings_staff')
  async twoPersonChange(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(twoPersonRuleChangeSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/settings/two-person', request: { required: body.required } },
      (trx) => this.twoPerson.change(trx, staff, body, meta),
    );
  }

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
