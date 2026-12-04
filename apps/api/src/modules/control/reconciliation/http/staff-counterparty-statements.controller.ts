import { Body, Controller, Get, Inject, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { counterpartyStatementEntrySchema, counterpartyStatementListQuerySchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { CounterpartyStatementService } from '../application/counterparty-statement.service.js';

/** Counterparty statements (P5-14, P5-26): read for dashboard viewers, entered by finance or the GM. */
@Controller('v1/staff/counterparty-statements')
@UseGuards(StaffGuard)
export class StaffCounterpartyStatementsController {
  constructor(
    @Inject(CounterpartyStatementService) private readonly statements: CounterpartyStatementService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(counterpartyStatementListQuerySchema, raw);
    return { statements: await this.statements.list(q) } as unknown as JsonValue;
  }

  @Post()
  @RequirePermission('second_approval_money_price')
  async enter(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(counterpartyStatementEntrySchema, raw);
    const meta = getRequestMeta(req);
    const request: Record<string, JsonValue> = { counterpartyId: body.counterpartyId, businessDate: body.businessDate, unit: body.unit, statedNet: body.statedNet };
    if (body.note !== undefined) request['note'] = body.note;
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/counterparty-statements', request },
      (trx) => this.statements.enter(trx, staff.id, body, meta),
    );
  }
}
