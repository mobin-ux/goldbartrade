import { Inject, Injectable } from '@nestjs/common';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue } from '../../../../db/types.js';
import { maskMobile } from '../../common/identifiers.js';
import { DepositService } from '../../payments/application/deposit.service.js';
import { WithdrawalService } from '../../payments/application/withdrawal.service.js';
import { WalletService } from '../../wallet/wallet.service.js';
import { BankInstrumentService } from './bank-instrument.service.js';
import { KycService } from './kyc.service.js';

/** Staff read model of customers. Identifiers are masked; unmasking is not offered here. */
@Injectable()
export class CustomerDirectoryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(DepositService) private readonly deposits: DepositService,
    @Inject(WithdrawalService) private readonly withdrawals: WithdrawalService,
    @Inject(BankInstrumentService) private readonly banks: BankInstrumentService,
    @Inject(KycService) private readonly kyc: KycService,
  ) {}

  async list(filter: { q?: string | undefined; offset: number; limit: number }): Promise<JsonValue[]> {
    let query = this.db
      .selectFrom('customers as c')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'c.id')
      .select(['c.id', 'c.mobile_e164', 'c.status', 'c.created_at', 'p.kyc_level', 'p.first_name', 'p.last_name'])
      .orderBy('c.created_at', 'desc')
      .offset(filter.offset)
      .limit(filter.limit);
    if (filter.q) {
      const q = filter.q.trim();
      if (/^\+?[0-9]{6,15}$/.test(q)) {
        const e164 = q.startsWith('+') ? q : q.startsWith('0') ? `+98${q.slice(1)}` : `+${q}`;
        query = query.where('c.mobile_e164', '=', e164);
      } else {
        const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
        query = query.where((eb) => eb.or([eb('p.first_name', 'ilike', like), eb('p.last_name', 'ilike', like)]));
      }
    }
    const rows = await query.execute();
    return rows.map((r) => ({
      id: r.id,
      mobileMasked: maskMobile(r.mobile_e164),
      status: r.status,
      level: r.kyc_level ?? 'L0',
      name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
      createdAt: r.created_at.toISOString(),
    }));
  }

  async detail(customerId: string): Promise<JsonValue | null> {
    const c = await this.db
      .selectFrom('customers')
      .select(['id', 'mobile_e164'])
      .where('id', '=', customerId)
      .executeTakeFirst();
    if (!c) return null;
    const [profile, wallet, deposits, withdrawals, instruments, kyc] = await Promise.all([
      this.kyc.profile({ id: c.id, mobileE164: c.mobile_e164 }, maskMobile),
      this.wallet.getWallet(c.id),
      this.deposits.staffList({ customerId: c.id }),
      this.withdrawals.staffList({ customerId: c.id }),
      this.banks.list(c.id),
      this.kyc.status(c.id),
    ]);
    return { profile, wallet: WalletService.view(wallet), deposits, withdrawals, instruments, kyc };
  }
}
