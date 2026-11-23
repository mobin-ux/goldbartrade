import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ErrorCode, specialDayUpsertSchema, staffMarketPatchSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, parseId } from '../../../customer-access/common/http-helpers.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { MarketService } from '../application/market.service.js';

/**
 * AdminMarket: live status, kill switches, closed message, special days. Changes are audited.
 * Weekly hours (`market.trading_hours`) affect money and change via UPDATE_SETTING_MONEY.
 */
@Controller('v1/staff/market')
@UseGuards(StaffGuard)
export class StaffMarketController {
  constructor(
    @Inject(MarketService) private readonly market: MarketService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async view(): Promise<JsonValue> {
    return { market: await this.market.staffView() };
  }

  @Patch()
  @RequirePermission('submit_price_fee_changes')
  async patch(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(staffMarketPatchSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'PATCH /v1/staff/market', request: body },
      async (trx) => {
        let changed = false;
        if (body.kill) {
          const result = await this.market.setKill(trx, staff.id, body.kill, meta);
          if (!result.ok) return refusal(result.status, result.code, result.message);
          changed = result.value.changed;
        }
        if (body.closedMessageFa !== undefined) {
          await this.market.setClosedMessage(trx, staff.id, body.closedMessageFa);
          changed = true;
        }
        return okResult(200, { changed, market: await this.market.staffView(trx) });
      },
    );
  }

  @Post('special-days')
  @RequirePermission('submit_price_fee_changes')
  async upsertSpecialDay(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(specialDayUpsertSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/market/special-days', request: body },
      async (trx) => okResult(200, { specialDay: await this.market.upsertSpecialDay(trx, staff.id, body, meta) }),
    );
  }

  @Delete('special-days/:id')
  @RequirePermission('submit_price_fee_changes')
  async deleteSpecialDay(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `DELETE /v1/staff/market/special-days/${id}`, request: { id } },
      async (trx) =>
        (await this.market.deleteSpecialDay(trx, staff.id, id, meta))
          ? okResult(200, { deleted: true })
          : refusal(404, ErrorCode.NOT_FOUND, 'Special day not found'),
    );
  }
}
