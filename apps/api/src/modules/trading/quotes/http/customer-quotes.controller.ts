import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { createQuoteSchema, tradeTermsQuerySchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { CustomerContextLoader } from '../../../customer-access/common/customer-context.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { QuoteService } from '../application/quote.service.js';
import type { QuoteRequest } from '../domain/quote.domain.js';

@Controller('v1/quotes')
@UseGuards(CustomerGuard)
export class CustomerQuotesController {
  constructor(
    @Inject(QuoteService) private readonly quotes: QuoteService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(CustomerContextLoader) private readonly customers: CustomerContextLoader,
  ) {}

  /** Body carries preview inputs only; price, fee and totals are computed here. */
  @Post()
  async create(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(createQuoteSchema, raw);
    const customer = await this.customers.load(principal);
    const request: QuoteRequest =
      body.inputMode === 'TOMAN'
        ? { instrument: body.instrument, side: body.side, inputMode: 'TOMAN', amountToman: BigInt(body.amountToman) }
        : { instrument: body.instrument, side: body.side, inputMode: 'QUANTITY', quantity: BigInt(body.quantity) };
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/quotes', request: body },
      async (trx) => {
        const result = await this.quotes.issue(trx, customer.id, request);
        return result.ok ? okResult(201, { quote: result.value }) : refusal(result.status, result.code, result.message);
      },
    );
  }

  /** Read-only preview terms for the order form (price now, fee, minimums, quote validity). */
  @Get('terms')
  async terms(@Query() raw: unknown): Promise<JsonValue> {
    const { instrument, side } = parseBody(tradeTermsQuerySchema, raw);
    const terms = await this.quotes.terms(instrument, side);
    if (!terms) throw notFound('Published price');
    return { terms };
  }

  @Get(':id')
  async get(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const quote = await this.quotes.get(parseId(rawId), customer.id);
    if (!quote) throw notFound('Quote');
    return { quote };
  }
}
