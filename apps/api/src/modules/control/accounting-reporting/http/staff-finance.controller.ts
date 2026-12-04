import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { financeQuerySchema, journalListQuerySchema } from '@sharghi/contracts';
import { parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { FinanceService } from '../application/finance.service.js';

/** Finance read model and the latest journals (P5-11, P5-28): read-only, for dashboard viewers. */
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

  @Get('ledger/journals')
  @RequirePermission('view_dashboard_reports')
  async journals(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(journalListQuerySchema, raw);
    return { journals: await this.finance.journals(q.before, q.limit ?? 20) } as unknown as JsonValue;
  }
}
