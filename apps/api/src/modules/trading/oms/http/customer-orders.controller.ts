import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { submitOrderSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { CustomerContextLoader } from '../../../customer-access/common/customer-context.js';
import { idempotentWithPrepare, notFound, parseId } from '../../../customer-access/common/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { OrderService } from '../application/order.service.js';

@Controller('v1/orders')
@UseGuards(CustomerGuard)
export class CustomerOrdersController {
  constructor(
    @Inject(OrderService) private readonly orders: OrderService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(CustomerContextLoader) private readonly customers: CustomerContextLoader,
  ) {}

  /** Body is `{ quoteId }` only; every figure comes from the stored quote. */
  @Post()
  async submit(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(submitOrderSchema, raw);
    const customer = await this.customers.load(principal);
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/orders', request: body },
      () => this.orders.prepareSubmit(customer.id, body.quoteId),
      (trx, prep) => this.orders.submit(trx, customer, body.quoteId, meta, prep),
    );
  }

  @Get()
  async list(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { orders: await this.orders.listForCustomer(customer.id) };
  }

  @Get(':id')
  async get(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const order = await this.orders.getForCustomer(customer.id, parseId(rawId));
    if (!order) throw notFound('Order');
    return { order };
  }
}
