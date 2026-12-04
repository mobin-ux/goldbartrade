import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  businessDateSchema,
  businessDayListQuerySchema,
  caseCarryForwardSchema,
  caseCorrectSchema,
  caseMatchSchema,
  caseTransferSchema,
  uuidSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, notFound } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { CaseResolutionService } from '../application/case-resolution.service.js';
import { CounterpartyStatementService } from '../application/counterparty-statement.service.js';
import { ReconciliationRunService } from '../application/reconciliation-run.service.js';

/**
 * Business days, nightly reconciliation (P5-4…P5-6, ADR 0010), resolving cases and closing a day
 * (ADR 0011). Read for any dashboard viewer; finance or the general manager act, and the actions
 * that post or close go through a different second approver.
 */
@Controller('v1/staff/reconciliation')
@UseGuards(StaffGuard)
export class StaffReconciliationController {
  constructor(
    @Inject(ReconciliationRunService) private readonly runs: ReconciliationRunService,
    @Inject(CaseResolutionService) private readonly cases: CaseResolutionService,
    @Inject(CounterpartyStatementService) private readonly counterparties: CounterpartyStatementService,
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

  /** P5-26: each counterparty and unit of the day, derived at the cutoff against what it stated. */
  @Get('days/:date/counterparties')
  @RequirePermission('view_dashboard_reports')
  async counterpartyPositions(@Param('date') rawDate: string): Promise<JsonValue> {
    const positions = await this.counterparties.positions(parseBody(businessDateSchema, rawDate));
    if (!positions) throw notFound('Business day');
    return { counterparties: positions } as unknown as JsonValue;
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

  /** P5-7: submits CLOSE_BUSINESS_DAY; a different second approver closes the day. */
  @Post('days/:date/close')
  @RequirePermission('second_approval_money_price')
  async close(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('date') rawDate: string): Promise<JsonValue> {
    const date = parseBody(businessDateSchema, rawDate);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reconciliation/days/${date}/close`, request: { date } },
      (trx) => this.cases.requestClose(trx, staff, date, meta),
    );
  }

  /** Movements that fit an unmatched line on every rule but the tracking number (manual-match picker). */
  @Get('cases/:id/match-candidates')
  @RequirePermission('view_dashboard_reports')
  async matchCandidates(@Param('id') rawId: string): Promise<JsonValue> {
    const candidates = await this.runs.matchCandidates(parseBody(uuidSchema, rawId));
    if (!candidates) throw notFound('Unmatched statement line case');
    return { candidates } as unknown as JsonValue;
  }

  /** Manual match of a statement line to its movement (ADR 0011); resolves the line's and the journal's cases. */
  @Post('cases/:id/match')
  @RequirePermission('second_approval_money_price')
  async match(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseBody(uuidSchema, rawId);
    const body = parseBody(caseMatchSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reconciliation/cases/${id}/match`, request: body as unknown as JsonValue },
      (trx) => this.cases.match(trx, staff, id, body, meta),
    );
  }

  /** P5-8, P5-25: submits CORRECTING_JOURNAL for a bank difference. */
  @Post('cases/:id/correct')
  @RequirePermission('second_approval_money_price')
  async correct(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseBody(uuidSchema, rawId);
    const body = parseBody(caseCorrectSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reconciliation/cases/${id}/correct`, request: body },
      (trx) => this.cases.requestCorrection(trx, staff, id, body, meta),
    );
  }

  /** P5-22: submits CARRY_FORWARD_CASE for a bank timing item. */
  @Post('cases/:id/carry-forward')
  @RequirePermission('second_approval_money_price')
  async carryForward(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseBody(uuidSchema, rawId);
    const body = parseBody(caseCarryForwardSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reconciliation/cases/${id}/carry-forward`, request: body },
      (trx) => this.cases.requestCarryForward(trx, staff, id, body, meta),
    );
  }

  /** P5-24: settles a segregation case with an executed treasury transfer after the day's cutoff. */
  @Post('cases/:id/transfer')
  @RequirePermission('second_approval_money_price')
  async transfer(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseBody(uuidSchema, rawId);
    const body = parseBody(caseTransferSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/reconciliation/cases/${id}/transfer`, request: body },
      (trx) => this.cases.settleByTransfer(trx, staff, id, body, meta),
    );
  }
}
