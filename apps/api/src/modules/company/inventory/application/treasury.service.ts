import { Inject, Injectable } from '@nestjs/common';
import type { TreasuryView } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { sellCapacity, type SellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import { hasOpenCountDiff } from './count-flag.js';
import { SafeAccessService } from './safe-access.service.js';
import { VaultCountService } from './vault-count.service.js';

const PPM = 1_000_000n;

function unitView(c: SellCapacity): TreasuryView['gold'] {
  return {
    vault: c.vault.toString(),
    pieceBacked: c.pieceBacked.toString(),
    backingPieces: c.backingPieces,
    ledgerVault: c.ledgerVault.toString(),
    source: c.source,
    customerLiabilities: c.customerLiabilities.toString(),
    openBuyOrders: c.openBuyOrders.toString(),
    capacity: c.capacity.toString(),
    coveragePpm: c.customerLiabilities > 0n ? ((c.vault * PPM) / c.customerLiabilities).toString() : null,
  };
}

/** AdminTreasury read model: KPIs, count state, safe log and the delivery-bar matrix, all live. */
@Injectable()
export class TreasuryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SafeAccessService) private readonly safe: SafeAccessService,
    @Inject(VaultCountService) private readonly counts: VaultCountService,
  ) {}

  async view(): Promise<TreasuryView> {
    const db = this.db;
    const [gold, coins, countDiffOpen, counts, safe, bars, now] = await Promise.all([
      sellCapacity(db, 'GOLD_750'),
      sellCapacity(db, 'EMAMI_COIN'),
      hasOpenCountDiff(db),
      this.counts.overview(db),
      this.safe.list(db),
      db
        .selectFrom('inventory_pieces')
        .select([
          'scale_weight_mg',
          sql<string>`count(*) FILTER (WHERE status = 'FREE')::text`.as('free'),
          sql<string>`count(*) FILTER (WHERE status = 'RESERVED_DELIVERY')::text`.as('reserved'),
        ])
        .where('kind', '=', 'DELIVERY_BAR')
        .where('status', 'in', ['FREE', 'RESERVED_DELIVERY'])
        .groupBy('scale_weight_mg')
        .orderBy('scale_weight_mg')
        .execute(),
      sql<{ now: Date }>`SELECT now() AS now`.execute(db),
    ]);
    return {
      gold: unitView(gold),
      coins: unitView(coins),
      countDiffOpen,
      openItems: counts.openItems,
      activeCount: counts.active,
      lastCount: counts.last,
      safe,
      deliveryBars: bars.map((b) => ({ sizeMg: (b.scale_weight_mg ?? 0n).toString(), free: Number(b.free), reserved: Number(b.reserved) })),
      now: now.rows[0]!.now.toISOString(),
    };
  }
}
