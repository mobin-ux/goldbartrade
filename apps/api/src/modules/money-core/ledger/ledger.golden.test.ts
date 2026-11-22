import { asPpm, asRial, feeCeilRial } from '@sharghi/money';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertCustomer, setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { LedgerService } from './application/ledger.service.js';
import type { JournalLine, LedgerUnit } from './domain/ledger.domain.js';

/**
 * Golden test from the designs (brief §7), order 48217: customer sells 8.000 g at
 * 24,593,000 Toman/g with 0.5% commission.
 * Integration test: needs PostgreSQL (DATABASE_URL, default docker-compose); skipped otherwise.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[ledger.golden] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('ledger golden: sell 8.000 g @ 24,593,000 Toman/g', () => {
  let ledger: LedgerService;

  beforeAll(() => {
    ledger = new LedgerService(ctx!.db);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('posts the journal from brief §7 and every unit balances', async () => {
    const db = ctx!.db;
    const customerId = await insertCustomer(db, '+989121234567');
    await ledger.ensureCustomerAccounts(customerId);

    const grams8Mg = 8000n;
    const priceTomanPerGram = 24_593_000n;
    // value = price/g * mg / 1000 Toman, converted to Rial (x10). Exact for these inputs.
    const valueToman = (priceTomanPerGram * grams8Mg) / 1000n;
    expect((priceTomanPerGram * grams8Mg) % 1000n).toBe(0n);
    const valueIrr = valueToman * 10n;
    const feeIrr = feeCeilRial(asRial(valueIrr), asPpm(5000n));
    const netIrr = valueIrr - feeIrr;

    expect(valueIrr).toBe(1_967_440_000n);
    expect(feeIrr).toBe(9_837_200n);
    expect(netIrr).toBe(1_957_602_800n);

    // --- account ids
    const availGold = await ledger.getCustomerAccountId(customerId, 'available', 'XAU750_MG');
    const reservedGold = await ledger.getCustomerAccountId(customerId, 'reserved_order', 'XAU750_MG');
    const availIrr = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
    const tpXau = await ledger.getCompanyAccountId('trading_position_xau', 'XAU750_MG');
    const tpIrr = await ledger.getCompanyAccountId('trading_position_irr', 'IRR');
    const feeRevenue = await ledger.getCompanyAccountId('fee_revenue', 'IRR');

    // --- precondition: customer owns 8.000 g and has it reserved for the sell order
    await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_FUND_GOLD',
      actor: { type: 'system' },
      lines: [
        { accountId: tpXau, unit: 'XAU750_MG', side: 'debit', amount: grams8Mg },
        { accountId: availGold, unit: 'XAU750_MG', side: 'credit', amount: grams8Mg },
      ],
    });
    await ledger.transferHold({
      idempotencyKey: uuidv7(),
      customerId,
      unit: 'XAU750_MG',
      amount: grams8Mg,
      reason: 'order',
      direction: 'hold',
      actor: { type: 'system' },
    });
    expect(await ledger.getBalance(reservedGold)).toBe(grams8Mg);

    const feeBefore = await ledger.getBalance(feeRevenue);
    const tpXauBefore = await ledger.getBalance(tpXau);
    const tpIrrBefore = await ledger.getBalance(tpIrr);

    // --- the golden journal (order 48217)
    const lines: JournalLine[] = [
      { accountId: reservedGold, unit: 'XAU750_MG', side: 'debit', amount: grams8Mg },
      { accountId: tpXau, unit: 'XAU750_MG', side: 'credit', amount: grams8Mg },
      { accountId: tpIrr, unit: 'IRR', side: 'debit', amount: valueIrr },
      { accountId: availIrr, unit: 'IRR', side: 'credit', amount: netIrr },
      { accountId: feeRevenue, unit: 'IRR', side: 'credit', amount: feeIrr },
    ];
    const key = uuidv7();
    const posted = await ledger.postJournal({
      idempotencyKey: key,
      type: 'ORDER_SELL_COMPLETED',
      causation: { type: 'order', id: '48217' },
      actor: { type: 'system' },
      lines,
    });
    expect(posted.replayed).toBe(false);

    // entries stored exactly as specified
    const stored = await db
      .selectFrom('ledger_entries')
      .select(['account_id', 'unit', 'side', 'amount'])
      .where('journal_id', '=', posted.journalId)
      .execute();
    const norm = (l: { accountId: string; unit: string; side: string; amount: bigint }): string =>
      `${l.accountId}|${l.unit}|${l.side}|${l.amount}`;
    expect(stored.map((s) => norm({ accountId: s.account_id, unit: s.unit, side: s.side, amount: s.amount })).sort()).toEqual(
      lines.map(norm).sort(),
    );

    // each unit balances within the journal
    const perUnit = await sql<{ unit: LedgerUnit; debit: bigint; credit: bigint }>`
      SELECT unit,
             COALESCE(SUM(amount) FILTER (WHERE side = 'debit'), 0)::bigint AS debit,
             COALESCE(SUM(amount) FILTER (WHERE side = 'credit'), 0)::bigint AS credit
        FROM ledger_entries WHERE journal_id = ${posted.journalId} GROUP BY unit`.execute(db);
    expect(perUnit.rows).toHaveLength(2);
    for (const row of perUnit.rows) {
      expect(row.debit).toBe(row.credit);
    }

    // resulting balances
    expect(await ledger.getBalance(reservedGold)).toBe(0n);
    expect(await ledger.getBalance(availIrr)).toBe(1_957_602_800n);
    expect((await ledger.getBalance(feeRevenue)) - feeBefore).toBe(9_837_200n);
    expect((await ledger.getBalance(tpXau)) - tpXauBefore).toBe(8000n);
    expect((await ledger.getBalance(tpIrr)) - tpIrrBefore).toBe(-1_967_440_000n);

    // global invariants
    const sums = await sql<{ unit: string; net: bigint }>`SELECT * FROM ledger_unit_sums()`.execute(db);
    for (const row of sums.rows) {
      expect(row.net).toBe(0n);
    }
    expect(await ledger.verifyBalances()).toEqual([]);

    // replay with the same key writes nothing new
    const again = await ledger.postJournal({
      idempotencyKey: key,
      type: 'ORDER_SELL_COMPLETED',
      causation: { type: 'order', id: '48217' },
      actor: { type: 'system' },
      lines,
    });
    expect(again.replayed).toBe(true);
    expect(again.journalId).toBe(posted.journalId);
  });
});
