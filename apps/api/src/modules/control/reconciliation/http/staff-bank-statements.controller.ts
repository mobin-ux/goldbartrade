import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { bankStatementImportSchema, bankStatementListQuerySchema, handStatementQuerySchema, handStatementSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { BankStatementService } from '../application/bank-statement.service.js';
import { HandStatementService } from '../application/hand-statement.service.js';

/**
 * Bank statements v2 (P5-20). Read for any dashboard viewer; finance or the general manager imports
 * a statement and re-runs matching. Neither posts to the ledger.
 */
@Controller('v1/staff/bank-statements')
@UseGuards(StaffGuard)
export class StaffBankStatementsController {
  constructor(
    @Inject(BankStatementService) private readonly statements: BankStatementService,
    @Inject(HandStatementService) private readonly byHand: HandStatementService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(bankStatementListQuerySchema, raw);
    return { statements: await this.statements.list(q.companyIban) } as unknown as JsonValue;
  }

  /** What a day recorded by hand would contain (P6-63). Declared before `:id`. */
  @Get('by-hand')
  @RequirePermission('second_approval_money_price')
  async handDraft(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(handStatementQuerySchema, raw);
    return { draft: await this.byHand.draft(q.companyIban, q.date) } as unknown as JsonValue;
  }

  @Post('by-hand')
  @RequirePermission('second_approval_money_price')
  async recordByHand(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(handStatementSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/bank-statements/by-hand', request: body }, (trx) =>
      this.byHand.record(trx, staff, body, meta),
    );
  }

  @Get(':id')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const detail = await this.statements.detail(parseId(rawId));
    if (!detail) throw notFound('Bank statement');
    return detail as unknown as JsonValue;
  }

  @Post()
  @RequirePermission('second_approval_money_price')
  async import(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(bankStatementImportSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/bank-statements', request: body }, (trx) =>
      this.statements.importStatement(trx, staff, body, meta),
    );
  }

  @Post(':id/match')
  @RequirePermission('second_approval_money_price')
  async rematch(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/bank-statements/${id}/match`, request: { id } }, (trx) =>
      this.statements.rematch(trx, staff, id, meta),
    );
  }
}
