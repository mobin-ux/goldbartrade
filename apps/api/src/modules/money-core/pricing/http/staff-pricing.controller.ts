import { Body, Controller, Get, Inject, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { pricingPreviewQuerySchema, pricingPublishSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { ApiException, getRequestMeta, parseBody } from '../../../../common/http.js';
import type { InstrumentCode, JsonValue } from '../../../../db/types.js';
import { idempotentWithPrepare } from '../../../customer-access/common/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { INSTRUMENTS, PricingService, type FeedObservation } from '../application/pricing.service.js';

/**
 * Staff pricing desk (AdminPricing). Spread / fee / manual-price changes go through
 * `POST /v1/staff/approvals` (UPDATE_SPREAD_FEE, SET_MANUAL_PRICE); this controller only reads,
 * ingests feed ticks and publishes with the already-effective settings.
 */
@Controller('v1/staff/pricing')
@UseGuards(StaffGuard)
export class StaffPricingController {
  constructor(
    @Inject(PricingService) private readonly pricing: PricingService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async view(): Promise<JsonValue> {
    return { pricing: await this.pricing.staffView() };
  }

  @Get('preview')
  @RequirePermission('view_dashboard_reports')
  async preview(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(pricingPreviewQuerySchema, raw);
    const prices = await this.pricing.preview(BigInt(q.midToman), BigInt(q.buySpreadPpm), BigInt(q.sellSpreadPpm), q.instrument);
    return {
      preview: {
        instrument: q.instrument,
        customerBuyToman: prices.customerBuyToman.toString(),
        customerSellToman: prices.customerSellToman.toString(),
      },
    };
  }

  /** Pull a fresh mid from the feed into `price_ticks` (adapter call before the transaction). */
  @Post('ingest')
  @RequirePermission('submit_price_fee_changes')
  async ingest(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(pricingPublishSchema, raw ?? {});
    const targets = body.instrument ? [body.instrument] : [...INSTRUMENTS];
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/pricing/ingest', request: body },
      () => Promise.all(targets.map((i) => this.pricing.fetchFeed(i))),
      async (trx, observations) => {
        const ticks = [];
        for (const obs of observations) {
          const tick = await this.pricing.recordTick(trx, obs);
          ticks.push({ instrument: tick.instrument, midToman: tick.midToman.toString(), source: tick.source, observedAt: tick.observedAt.toISOString() });
        }
        return { status: 201, body: { ticks } };
      },
    );
  }

  /**
   * Publish customer prices with the effective spreads/fee. Uses an active manual price, else the
   * latest fresh tick; when the tick is stale a fresh mid is fetched from the feed first.
   * All requested instruments publish atomically or not at all.
   */
  @Post('publish')
  @RequirePermission('submit_price_fee_changes')
  async publish(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(pricingPublishSchema, raw ?? {});
    const targets: InstrumentCode[] = body.instrument ? [body.instrument] : [...INSTRUMENTS];
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/pricing/publish', request: body },
      async () => {
        const fresh: FeedObservation[] = [];
        for (const instrument of targets) {
          if (await this.pricing.needsFreshMid(instrument)) {
            fresh.push(await this.pricing.fetchFeed(instrument));
          }
        }
        return fresh;
      },
      async (trx, fresh) => {
        for (const obs of fresh) {
          await this.pricing.recordTick(trx, obs);
        }
        const [now, window] = await Promise.all([this.pricing.dbNow(trx), this.pricing.stalenessSeconds(trx)]);
        const prices = [];
        for (const instrument of targets) {
          const result = await this.pricing.publishNow(trx, { instrument, actor: { type: 'staff', id: staff.id }, meta });
          if (!result.ok) {
            // throw (not return) so no instrument publishes when another one cannot
            throw new ApiException(result.status, result.code, result.message);
          }
          prices.push(this.pricing.staffPriceView(result.value, now, window));
        }
        return { status: 201, body: { prices } };
      },
    );
  }
}
