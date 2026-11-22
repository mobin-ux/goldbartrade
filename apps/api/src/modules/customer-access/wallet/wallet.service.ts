import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue } from '../../../db/types.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { iso, tomanString } from '../common/results.js';

export interface WalletBalances {
  irr: { available: bigint; reservedWithdrawal: bigint; reservedOrder: bigint; pendingDeposits: bigint };
  goldMg: { available: bigint; reserved: bigint };
  coins: { available: bigint; reserved: bigint };
}

const OPEN_DEPOSIT_STATES = ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED'] as const;

/** Read model over the ledger: every figure is derived from ledger balances, never stored here. */
@Injectable()
export class WalletService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  async getWallet(customerId: string, trx?: Db): Promise<WalletBalances> {
    const db = trx ?? this.db;
    await this.ledger.ensureCustomerAccounts(customerId, trx);
    const rows = await db
      .selectFrom('ledger_accounts as a')
      .innerJoin('ledger_account_balances as b', 'b.account_id', 'a.id')
      .select(['a.kind', 'a.unit', 'b.balance'])
      .where('a.owner_type', '=', 'customer')
      .where('a.owner_id', '=', customerId)
      .execute();
    const bal = (kind: string, unit: string): bigint =>
      rows.find((r) => r.kind === kind && r.unit === unit)?.balance ?? 0n;

    const pending = await db
      .selectFrom('deposits')
      .select(sql<string>`COALESCE(SUM(amount_irr), 0)::text`.as('total'))
      .where('customer_id', '=', customerId)
      .where('state', 'in', OPEN_DEPOSIT_STATES)
      .executeTakeFirstOrThrow();

    return {
      irr: {
        available: bal('available', 'IRR'),
        reservedWithdrawal: bal('reserved_withdrawal', 'IRR'),
        reservedOrder: bal('reserved_order', 'IRR'),
        pendingDeposits: BigInt(pending.total),
      },
      goldMg: {
        available: bal('available', 'XAU750_MG'),
        reserved: bal('reserved_order', 'XAU750_MG') + bal('reserved_delivery', 'XAU750_MG'),
      },
      coins: {
        available: bal('available', 'EMAMI_PC'),
        reserved: bal('reserved_order', 'EMAMI_PC') + bal('reserved_delivery', 'EMAMI_PC'),
      },
    };
  }

  static view(w: WalletBalances): JsonValue {
    return {
      irr: {
        available: w.irr.available.toString(),
        reservedWithdrawal: w.irr.reservedWithdrawal.toString(),
        reservedOrder: w.irr.reservedOrder.toString(),
        pendingDeposits: w.irr.pendingDeposits.toString(),
      },
      goldMg: { available: w.goldMg.available.toString(), reserved: w.goldMg.reserved.toString() },
      coins: { available: w.coins.available.toString(), reserved: w.coins.reserved.toString() },
    };
  }

  /** Deposits and withdrawals of one customer, newest first. */
  async listTransactions(customerId: string, limit = 50): Promise<JsonValue[]> {
    const capped = Math.min(Math.max(limit, 1), 200);
    const { rows } = await sql<{ id: string; kind: 'deposit' | 'withdraw'; amount_irr: bigint; state: string; created_at: Date }>`
      SELECT id, 'deposit' AS kind, amount_irr, state, created_at FROM deposits WHERE customer_id = ${customerId}
      UNION ALL
      SELECT id, 'withdraw' AS kind, amount_irr, state, created_at FROM withdrawals WHERE customer_id = ${customerId}
      ORDER BY created_at DESC
      LIMIT ${capped}`.execute(this.db);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      amountIrr: r.amount_irr.toString(),
      amountToman: tomanString(r.amount_irr),
      state: r.state,
      createdAt: iso(r.created_at),
    }));
  }

  /**
   * Segregation check (brief §10): the customer-funds bank account must equal total customer
   * Rial liabilities (available + every reserved account).
   */
  async customerFundsReconciliation(trx?: Db): Promise<{ bank: bigint; liabilities: bigint; difference: bigint }> {
    const db = trx ?? this.db;
    const bankId = await this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR', trx);
    const bank = await this.ledger.getBalance(bankId, trx);
    const row = await db
      .selectFrom('ledger_accounts as a')
      .innerJoin('ledger_account_balances as b', 'b.account_id', 'a.id')
      .select(sql<string>`COALESCE(SUM(b.balance), 0)::text`.as('total'))
      .where('a.owner_type', '=', 'customer')
      .where('a.unit', '=', 'IRR')
      .executeTakeFirstOrThrow();
    const liabilities = BigInt(row.total);
    return { bank, liabilities, difference: bank - liabilities };
  }
}
