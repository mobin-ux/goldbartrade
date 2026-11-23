import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import { instrumentCodeSchema, tradeSideSchema } from '@sharghi/contracts';
import { z } from 'zod';
import { parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { notFound } from '../../../customer-access/common/http-helpers.js';
import { CustomerGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { INSTRUMENTS, PricingService } from '../application/pricing.service.js';

/** The customer sees one price per side: BUY (what they pay) by default, SELL on the sell flow. */
const sideQuery = z.object({ side: tradeSideSchema.optional() });

@Controller('v1/prices')
@UseGuards(CustomerGuard)
export class CustomerPricesController {
  constructor(@Inject(PricingService) private readonly pricing: PricingService) {}

  @Get()
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const { side = 'BUY' } = parseBody(sideQuery, raw);
    const views = await Promise.all(INSTRUMENTS.map((i) => this.pricing.getCustomerPriceView(i, side)));
    return { prices: views.filter((v) => v !== null) };
  }

  @Get(':instrument')
  async one(@Param('instrument') rawInstrument: string, @Query() raw: unknown): Promise<JsonValue> {
    const instrument = parseBody(instrumentCodeSchema, rawInstrument);
    const { side = 'BUY' } = parseBody(sideQuery, raw);
    const view = await this.pricing.getCustomerPriceView(instrument, side);
    if (!view) throw notFound('Published price');
    return { price: view };
  }
}
