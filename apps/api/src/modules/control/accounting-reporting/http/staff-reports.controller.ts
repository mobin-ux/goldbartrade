import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { reportKindSchema, reportQuerySchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotentWithPrepare, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { ReportRunsService } from '../application/report-runs.service.js';
import { ReportsService } from '../application/reports.service.js';

/**
 * AdminReports (P5-31, P5-32): read-only analytics and report files, for dashboard viewers;
 * `?from&to` are Tehran dates. Making a file is idempotent; every file made or downloaded is audited.
 */
@Controller('v1/staff/reports')
@UseGuards(StaffGuard)
export class StaffReportsController {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(ReportRunsService) private readonly runs: ReportRunsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('volume')
  @RequirePermission('view_dashboard_reports')
  async volume(@Query() raw: unknown): Promise<JsonValue> {
    return { volume: await this.reports.volume(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  @Get('rejections')
  @RequirePermission('view_dashboard_reports')
  async rejections(@Query() raw: unknown): Promise<JsonValue> {
    return { rejections: await this.reports.rejections(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  @Get('top-customers')
  @RequirePermission('view_dashboard_reports')
  async topCustomers(@Query() raw: unknown): Promise<JsonValue> {
    return { topCustomers: await this.reports.topCustomers(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  @Get('customer-growth')
  @RequirePermission('view_dashboard_reports')
  async customerGrowth(@Query() raw: unknown): Promise<JsonValue> {
    return { customerGrowth: await this.reports.customerGrowth(parseBody(reportQuerySchema, raw)) } as unknown as JsonValue;
  }

  /** The newest file of each kind, for the ready-reports card. */
  @Get('ready')
  @RequirePermission('view_dashboard_reports')
  async ready(): Promise<JsonValue> {
    return { ready: await this.runs.ready() } as unknown as JsonValue;
  }

  /** Make a file now. It is stored before the transaction; a replay answers from storage. */
  @Post(':kind/export')
  @RequirePermission('view_dashboard_reports')
  async export(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('kind') rawKind: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const kind = parseBody(reportKindSchema, rawKind);
    const body = parseBody(reportQuerySchema, raw);
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reports/${kind}/export`, request: { kind, from: body.from, to: body.to } },
      () => this.runs.produceForStaff(kind, body.from, body.to),
      (trx, file) => this.runs.export(trx, file, staff.id, meta),
    );
  }

  /** The file's bytes (CSV, UTF-8 with BOM), checked against its record. */
  @Get('runs/:id/download')
  @RequirePermission('view_dashboard_reports')
  async download(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<Buffer> {
    const file = await this.runs.download(parseId(rawId), staff.id, getRequestMeta(req));
    void reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${file.fileName}"`)
      .header('Cache-Control', 'no-store');
    return Buffer.from(file.bytes);
  }
}
