import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { JsonValue } from '../../../../db/types.js';
import { CustomerGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { MarketService } from '../application/market.service.js';

@Controller('v1/market')
@UseGuards(CustomerGuard)
export class CustomerMarketController {
  constructor(@Inject(MarketService) private readonly market: MarketService) {}

  @Get('status')
  async status(): Promise<JsonValue> {
    return { market: await this.market.getStatus() };
  }
}
