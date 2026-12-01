import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { reconciliationWaiveSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, idempotentWithPrepare, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { findingView, LedgerVerificationService, runView } from '../application/ledger-verification.service.js';

/**
 * Ledger verification for staff (step 2 slice 3): recent runs and open findings, an on-demand run
 * (e.g. before the Phase 5 day close) and the general manager's waive.
 */
@Controller('v1/staff/ledger')
@UseGuards(StaffGuard)
export class StaffLedgerController {
  constructor(
    @Inject(LedgerVerificationService) private readonly verification: LedgerVerificationService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('checks')
  @RequirePermission('view_dashboard_reports')
  async overview(): Promise<JsonValue> {
    const { runs, open } = await this.verification.overview();
    return { runs: runs.map(runView), openFindings: open.map(findingView) };
  }

  /** Runs the check now (outside the idempotency transaction: it uses its own snapshot). */
  @Post('checks')
  @RequirePermission('second_approval_money_price')
  async runNow(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal): Promise<JsonValue> {
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/ledger/checks', request: {} },
      () => this.verification.run('MANUAL', staff.id),
      async (_trx, result) => ({ status: 201, body: { check: { ...result } } }),
    );
  }

  @Post('findings/:id/waive')
  @RequirePermission('second_approval_money_price')
  async waive(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(reconciliationWaiveSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/ledger/findings/${id}/waive`, request: { id, note: body.note } },
      (trx) => this.verification.waive(trx, staff, id, body.note, meta),
    );
  }
}
