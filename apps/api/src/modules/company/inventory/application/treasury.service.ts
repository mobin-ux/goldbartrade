import { Inject, Injectable } from '@nestjs/common';
import type { TreasuryView } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import {
  sellCapacity,
  type SellCapacity,
} from '../../../money-core/pricing/application/sell-capacity.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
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
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  async view(): Promise<TreasuryView> {
    const db = this.db;
    const [gold, coins, countDiffOpen, counts, safe, bars, now, holders, sizes] = await Promise.all(
      [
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
        sql<{ n: string }>`
        SELECT count(DISTINCT a.owner_id)::text AS n
          FROM ledger_account_balances b
          JOIN ledger_accounts a ON a.id = b.account_id
         WHERE a.owner_type = 'customer' AND a.unit = 'XAU750_MG'
           AND a.kind IN ('available', 'reserved_order', 'reserved_delivery') AND b.balance > 0`.execute(
          db,
        ),
        this.settings.getJson('delivery.bar_sizes_mg'),
      ],
    );
    // Every size on offer (delivery.bar_sizes_mg), then any other size still in stock.
    const stock = new Map(
      bars.map((b) => [
        (b.scale_weight_mg ?? 0n).toString(),
        { free: Number(b.free), reserved: Number(b.reserved) },
      ]),
    );
    const offered = Array.isArray(sizes)
      ? sizes
          .filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0)
          .map(String)
      : [];
    const allSizes = [...new Set([...offered, ...stock.keys()])].sort((a, b) =>
      Number(BigInt(a) - BigInt(b)),
    );
    return {
      gold: unitView(gold),
      coins: unitView(coins),
      goldHolders: Number(holders.rows[0]?.n ?? 0),
      countDiffOpen,
      openItems: counts.openItems,
      activeCount: counts.active,
      lastCount: counts.last,
      safe,
      deliveryBars: allSizes.map((sizeMg) => ({
        sizeMg,
        free: stock.get(sizeMg)?.free ?? 0,
        reserved: stock.get(sizeMg)?.reserved ?? 0,
      })),
      now: now.rows[0]!.now.toISOString(),
    };
  }
}
