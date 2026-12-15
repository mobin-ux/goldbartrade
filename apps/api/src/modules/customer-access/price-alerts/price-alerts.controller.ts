import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { priceAlertActiveSchema, priceAlertCreateSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../common/http.js';
import type { JsonValue } from '../../../db/types.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { idempotent, parseId } from '../../platform/idempotency/http-helpers.js';
import type { AuthedRequest, CustomerPrincipal } from '../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../platform/identity-access/http/auth.guards.js';
import { PriceAlertService } from './price-alert.service.js';

/** PriceAlert.dc.html: the customer's alerts on the published BUY price. */
@Controller('v1/price-alerts')
@UseGuards(CustomerGuard)
export class PriceAlertsController {
  constructor(
    @Inject(PriceAlertService) private readonly alerts: PriceAlertService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  async list(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return this.alerts.list(customer.id);
  }

  @Post()
  async create(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(priceAlertCreateSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/price-alerts', request: body },
      (trx) => this.alerts.create(trx, customer.id, body, meta),
    );
  }

  @Post(':id/active')
  async setActive(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(priceAlertActiveSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      {
        idempotency: this.idempotency,
        req,
        reply,
        actor: { type: 'customer', id: customer.id },
        endpoint: 'POST /v1/price-alerts/:id/active',
        request: { id, ...body },
      },
      (trx) => this.alerts.setActive(trx, customer.id, id, body.active, meta),
    );
  }
}
