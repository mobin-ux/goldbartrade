import { Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { businessDateSchema, businessDayListQuerySchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, notFound } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { ReconciliationRunService } from '../application/reconciliation-run.service.js';

/**
 * Business days and nightly reconciliation (P5-4…P5-6, ADR 0010). Read for any dashboard viewer;
 * finance or the general manager may re-run a day on demand. Closing a day is slice 4b.
 */
@Controller('v1/staff/reconciliation')
@UseGuards(StaffGuard)
export class StaffReconciliationController {
  constructor(
    @Inject(ReconciliationRunService) private readonly runs: ReconciliationRunService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('days')
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(businessDayListQuerySchema, raw);
    return { days: await this.runs.list(q.from, q.to) } as unknown as JsonValue;
  }

  @Get('days/:date')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('date') rawDate: string): Promise<JsonValue> {
    const detail = await this.runs.detail(parseBody(businessDateSchema, rawDate));
    if (!detail) throw notFound('Business day');
    return detail as unknown as JsonValue;
  }

  @Post('days/:date/run')
  @RequirePermission('second_approval_money_price')
  async run(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('date') rawDate: string): Promise<JsonValue> {
    const date = parseBody(businessDateSchema, rawDate);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reconciliation/days/${date}/run`, request: { date } },
      (trx) => this.runs.runOnDemand(trx, staff.id, date, meta),
    );
  }
}
