import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { JsonValue } from '../../../db/types.js';
import type { CustomerPrincipal } from '../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../platform/identity-access/http/auth.guards.js';
import { WalletService } from './wallet.service.js';

@Controller('v1')
@UseGuards(CustomerGuard)
export class WalletController {
  constructor(@Inject(WalletService) private readonly wallet: WalletService) {}

  @Get('wallet')
  async getWallet(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { wallet: WalletService.view(await this.wallet.getWallet(customer.id)) };
  }

  @Get('transactions')
  async transactions(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { transactions: await this.wallet.listTransactions(customer.id) };
  }
}
