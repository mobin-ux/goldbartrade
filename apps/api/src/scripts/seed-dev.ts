/**
 * LOCAL DEVELOPMENT ONLY: creates a General Manager and allow-lists loopback so you can sign in to
 * the admin panel, then sets dev spreads, publishes fake-feed prices for both instruments and funds
 * the vault (1,000 g gold, 100 coins) with matching sample assayed pieces. Refuses to run with
 * NODE_ENV=production.
 *
 *   pnpm --filter @sharghi/api db:seed-dev
 *
 * Env: DATABASE_URL, SEED_ADMIN_USERNAME (default "admin"), SEED_ADMIN_PASSWORD (default: random,
 * printed once). The TOTP secret is printed once as an otpauth:// URI for your authenticator app.
 */
import { randomBytes } from 'node:crypto';
import { sql, type Insertable } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { createKysely, withTransaction, type Db } from '../db/kysely.js';
import { createPool } from '../db/pool.js';
import type { InventoryPiecesTable, PieceKind } from '../db/types.js';
import { allocatePieceCode } from '../modules/company/inventory/application/inventory.service.js';
import { pieceEq750 } from '../modules/company/inventory/domain/piece.js';
import { LedgerService } from '../modules/money-core/ledger/application/ledger.service.js';
import { INSTRUMENTS, PricingService } from '../modules/money-core/pricing/application/pricing.service.js';
import { FakePriceFeedAdapter } from '../modules/platform/adapters/fakes.js';
import { AuditService } from '../modules/platform/audit/audit.service.js';
import { OutboxService } from '../modules/platform/outbox/outbox.service.js';
import { SettingsService } from '../modules/platform/settings/settings.service.js';
import { StaffProvisioningService } from '../modules/platform/identity-access/application/staff-provisioning.service.js';
import { PasswordHasher } from '../modules/platform/identity-access/infra/password-hasher.js';
import { loadIdentitySecrets } from '../modules/platform/identity-access/infra/secrets.js';

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('seed-dev refuses to run with NODE_ENV=production');
  }
  const pool = createPool({ max: 2 });
  const db = createKysely(pool);
  try {
    const username = (process.env['SEED_ADMIN_USERNAME'] ?? 'admin').toLowerCase();
    const existing = await db.selectFrom('staff_users').select('id').where('username', '=', username).executeTakeFirst();
    let staffId: string;
    if (existing) {
      staffId = existing.id;
      console.log(`staff user "${username}" already exists`);
    } else {
      const password = process.env['SEED_ADMIN_PASSWORD'] ?? randomBytes(18).toString('base64url');
      const provisioning = new StaffProvisioningService(
        db,
        new AuditService(db),
        new PasswordHasher(),
        loadIdentitySecrets(),
      );
      const staff = await provisioning.provision({
        username,
        password,
        displayName: 'Dev General Manager',
        roleCode: 'GENERAL_MANAGER',
      });
      staffId = staff.id;
      console.log(`created General Manager "${username}"`);
      if (!process.env['SEED_ADMIN_PASSWORD']) {
        console.log(`password: ${password}`);
      }
      console.log(`TOTP (add to your authenticator app): ${staff.otpauthUri}`);
    }
    for (const [cidr, label] of [
      ['127.0.0.1/32', 'dev loopback v4'],
      ['::1/128', 'dev loopback v6'],
    ] as const) {
      await sql`INSERT INTO staff_ip_allowlist (cidr, label)
                SELECT ${cidr}::cidr, ${label}
                 WHERE NOT EXISTS (SELECT 1 FROM staff_ip_allowlist WHERE cidr = ${cidr}::cidr)`.execute(db);
    }
    console.log('loopback addresses are on the staff IP allow-list');

    await seedTrading(db, staffId);
  } finally {
    await db.destroy();
  }
}

/** Dev spreads matching the design artboards (P3-4); production changes go through approvals. */
const DEV_SPREAD_PPM = 5000;
const VAULT_TARGETS = [
  { kind: 'vault_gold', unit: 'XAU750_MG', target: 1_000_000n, label: 'mg gold' },
  { kind: 'vault_coin', unit: 'EMAMI_PC', target: 100n, label: 'coins' },
] as const;

/** Phase 3: spreads, fresh published prices for both instruments, and a funded vault. */
async function seedTrading(db: Db, staffId: string): Promise<void> {
  const audit = new AuditService(db);
  const settings = new SettingsService(db, audit);
  const pricing = new PricingService(db, settings, audit, new FakePriceFeedAdapter(), new OutboxService(db));
  const ledger = new LedgerService(db);

  const spreadKeys = ['pricing.buy_spread_ppm', 'pricing.sell_spread_ppm'];
  // each instrument has its own keys since 025 (UI-21)
  for (const key of [...spreadKeys, ...spreadKeys.flatMap((k) => INSTRUMENTS.map((i) => `${k}.${i}`))]) {
    if ((await settings.getEffective(key))?.value !== DEV_SPREAD_PPM) {
      // dev-only shortcut around the approval flow; refused in production above
      await sql`INSERT INTO settings (key, value_json, value_type, affects_money, created_by)
                VALUES (${key}, ${JSON.stringify(DEV_SPREAD_PPM)}::jsonb, 'integer', true, ${staffId})`.execute(db);
    }
  }
  console.log(`spreads: buy/sell ${DEV_SPREAD_PPM} ppm`);

  for (const instrument of INSTRUMENTS) {
    const obs = await pricing.fetchFeed(instrument);
    const published = await withTransaction(db, async (trx) => {
      await pricing.recordTick(trx, obs);
      const result = await pricing.publishNow(trx, { instrument, actor: { type: 'staff', id: staffId } });
      if (!result.ok) throw new Error(`publish ${instrument} failed: ${result.message}`);
      return result.value;
    });
    console.log(
      `published ${instrument}: mid ${published.midToman} → buy ${published.customerBuyToman} / sell ${published.customerSellToman} Toman`,
    );
  }

  for (const v of VAULT_TARGETS) {
    const vaultId = await ledger.getCompanyAccountId(v.kind, v.unit);
    const capitalId = await ledger.getCompanyAccountId('capital', v.unit);
    const balance = await ledger.getBalance(vaultId);
    if (balance < v.target) {
      await ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'DEV_VAULT_FUNDING',
        actor: { type: 'staff', id: staffId },
        lines: [
          { accountId: vaultId, unit: v.unit, side: 'debit', amount: v.target - balance },
          { accountId: capitalId, unit: v.unit, side: 'credit', amount: v.target - balance },
        ],
      });
    }
    console.log(`${v.kind}: ${balance < v.target ? v.target : balance} ${v.label}`);
  }

  await seedInventory(db, staffId);
}

/**
 * Phase 4: sample assayed pieces (design AdminTreasury rows) that make up exactly the funded dev
 * vault, so piece-backed T (P4-1) equals the DEV_VAULT_FUNDING ledger balance. They are opening
 * stock for that journal, so no extra intake journal is posted. Skipped once any piece exists.
 */
async function seedInventory(db: Db, staffId: string): Promise<void> {
  const existing = await db.selectFrom('inventory_pieces').select('id').limit(1).executeTakeFirst();
  if (existing) {
    console.log('inventory: pieces already exist, skipped');
    return;
  }
  const goldTarget = VAULT_TARGETS[0].target;
  const sample = [
    { kind: 'MELTED', weight: 112_340n, purity: 740n, assay: '88120', lab: 'آزمایشگاه الف', location: 'قفسه ۲' },
    { kind: 'MELTED', weight: 98_115n, purity: 745n, assay: '88097', lab: 'آزمایشگاه الف', location: 'قفسه ۲' },
    { kind: 'MELTED', weight: 150_002n, purity: 750n, assay: '87955', lab: 'آزمایشگاه ب', location: 'قفسه ۱' },
    { kind: 'MELTED', weight: 61_480n, purity: 738n, assay: '87901', lab: 'آزمایشگاه الف', location: 'قفسه ۱' },
    { kind: 'DELIVERY_BAR', weight: 2_500n, purity: 750n, assay: '31044', lab: null, location: 'کشوی تحویل' },
    { kind: 'DELIVERY_BAR', weight: 2_500n, purity: 750n, assay: '31043', lab: null, location: 'کشوی تحویل' },
    { kind: 'DELIVERY_BAR', weight: 5_000n, purity: 750n, assay: '29880', lab: null, location: 'کشوی تحویل' },
  ] as const;
  const rows: Array<{ kind: PieceKind; weight: bigint; purity: bigint; assay: string; lab: string | null; location: string }> = [...sample];
  const used = rows.reduce((sum, r) => sum + pieceEq750(r.weight, r.purity), 0n);
  if (used < goldTarget) {
    rows.push({ kind: 'MELTED', weight: goldTarget - used, purity: 750n, assay: '90001', lab: 'آزمایشگاه ب', location: 'قفسه ۳' });
  }
  await withTransaction(db, async (trx) => {
    const insert = async (values: Insertable<InventoryPiecesTable>): Promise<void> => {
      const row = await trx.insertInto('inventory_pieces').values(values).returning(['id', 'status']).executeTakeFirstOrThrow();
      await trx
        .insertInto('inventory_piece_events')
        .values({ piece_id: row.id, kind: 'intake', to_status: row.status, actor_type: 'staff', actor_id: staffId, data_json: JSON.stringify({ seed: 'dev-opening-stock' }) })
        .execute();
    };
    for (const r of rows) {
      await insert({
        code: await allocatePieceCode(trx, r.kind),
        kind: r.kind,
        status: 'FREE',
        scale_weight_mg: r.weight,
        purity_ppt: r.purity,
        eq750_mg: pieceEq750(r.weight, r.purity),
        assay_code: r.assay,
        lab: r.lab,
        location: r.location,
        created_by: staffId,
      });
    }
    await insert({ code: await allocatePieceCode(trx, 'COIN_BATCH'), kind: 'COIN_BATCH', status: 'FREE', coin_count: VAULT_TARGETS[1].target, seal_number: '5510', location: 'صندوق سکه', created_by: staffId });
    await insert({ code: await allocatePieceCode(trx, 'HEDGE_IN_TRANSIT'), kind: 'HEDGE_IN_TRANSIT', status: 'IN_TRANSIT', scale_weight_mg: 25_000n, location: 'از کارگاه آبشده نیکان', created_by: staffId });
  });
  console.log(`inventory: ${rows.length + 2} sample pieces (${goldTarget} mg eq750 backing, ${VAULT_TARGETS[1].target} coins, 1 in transit)`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
