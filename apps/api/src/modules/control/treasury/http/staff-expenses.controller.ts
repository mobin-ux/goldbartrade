import { Body, Controller, Get, Inject, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { capitalMovementRequestSchema, expenseListQuerySchema, expenseRequestSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { ExpenseService } from '../application/expense.service.js';

/** Request fingerprint: the parsed body without absent optionals. */
function fingerprint(body: Readonly<Record<string, string | undefined>>): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const [k, v] of Object.entries(body)) if (v !== undefined) out[k] = v;
  return out;
}

/**
 * Operating expenses and capital movements (P5-10). Read for any dashboard viewer; finance or the
 * general manager submits, and a different person approves through `/v1/staff/approvals`.
 */
@Controller('v1/staff')
@UseGuards(StaffGuard)
export class StaffExpensesController {
  constructor(
    @Inject(ExpenseService) private readonly expenses: ExpenseService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('expenses')
  @RequirePermission('view_dashboard_reports')
  async listExpenses(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(expenseListQuerySchema, raw);
    return { expenses: await this.expenses.listExpenses(q) } as unknown as JsonValue;
  }

  @Post('expenses')
  @RequirePermission('second_approval_money_price')
  async requestExpense(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(expenseRequestSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/expenses', request: fingerprint(body) }, (trx) =>
      this.expenses.requestExpense(trx, staff, body, meta),
    );
  }

  @Get('capital-movements')
  @RequirePermission('view_dashboard_reports')
  async listCapital(): Promise<JsonValue> {
    return { capitalMovements: await this.expenses.listCapital() } as unknown as JsonValue;
  }

  @Post('capital-movements')
  @RequirePermission('second_approval_money_price')
  async requestCapital(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(capitalMovementRequestSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/capital-movements', request: fingerprint(body) },
      (trx) => this.expenses.requestCapital(trx, staff, body, meta),
    );
  }
}
