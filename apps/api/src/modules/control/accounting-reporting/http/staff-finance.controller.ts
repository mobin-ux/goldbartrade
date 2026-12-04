import { Controller, Get, Inject, Query, Req, Res, UseGuards } from '@nestjs/common';
import { financeQuerySchema, journalListQuerySchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { FinanceService } from '../application/finance.service.js';

/** Finance read model, the latest journals and the accountant export (P5-11, P5-28, P5-30): read-only, for dashboard viewers. */
@Controller('v1/staff')
@UseGuards(StaffGuard)
export class StaffFinanceController {
  constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

  @Get('finance')
  @RequirePermission('view_dashboard_reports')
  async view(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(financeQuerySchema, raw);
    return { finance: await this.finance.finance(q.from, q.to) } as unknown as JsonValue;
  }

  /** Every ledger line of the period as CSV (UTF-8 with BOM); audited. */
  @Get('finance/export')
  @RequirePermission('view_dashboard_reports')
  async export(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Query() raw: unknown): Promise<string> {
    const q = parseBody(financeQuerySchema, raw);
    const csv = await this.finance.exportCsv(q.from, q.to, staff.id, getRequestMeta(req));
    void reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="ledger-${q.from}-${q.to}.csv"`)
      .header('Cache-Control', 'no-store');
    return csv;
  }

  @Get('ledger/journals')
  @RequirePermission('view_dashboard_reports')
  async journals(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(journalListQuerySchema, raw);
    return { journals: await this.finance.journals(q.before, q.limit ?? 20) } as unknown as JsonValue;
  }
}
