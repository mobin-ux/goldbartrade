import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertCustomer, setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { LedgerService } from './application/ledger.service.js';
import {
  CoverageBreachError,
  IdempotencyConflictError,
  InsufficientFundsError,
  InvalidJournalError,
  type LedgerUnit,
} from './domain/ledger.domain.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[ledger.integration] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

let phoneCounter = 0;
async function newCustomer(db: TestDb['db']): Promise<string> {
  phoneCounter += 1;
  return insertCustomer(db, `+98912000${String(phoneCounter).padStart(4, '0')}`);
}

describe.skipIf(ctx === null)('ledger (real PostgreSQL)', () => {
  let ledger: LedgerService;

  beforeAll(() => {
    ledger = new LedgerService(ctx!.db);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  async function fund(customerId: string, unit: LedgerUnit, amount: bigint): Promise<void> {
    const tpKind =
      unit === 'IRR' ? 'trading_position_irr' : unit === 'XAU750_MG' ? 'trading_position_xau' : 'trading_position_emami';
    const tp = await ledger.getCompanyAccountId(tpKind, unit);
    const avail = await ledger.getCustomerAccountId(customerId, 'available', unit);
    await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_FUND',
      actor: { type: 'system' },
      lines: [
        { accountId: tp, unit, side: 'debit', amount },
        { accountId: avail, unit, side: 'credit', amount },
      ],
    });
  }

  it('seeds the company chart of accounts', async () => {
    const rows = await ctx!.db.selectFrom('ledger_accounts').select(['kind', 'unit']).where('owner_type', '=', 'company').execute();
    const keys = new Set(rows.map((r) => `${r.kind}:${r.unit}`));
    for (const k of [
      'customer_funds_bank:IRR',
      'operating_bank:IRR',
      'vault_gold:XAU750_MG',
      'vault_coin:EMAMI_PC',
      'trading_position_irr:IRR',
      'trading_position_xau:XAU750_MG',
      'trading_position_emami:EMAMI_PC',
      'fee_revenue:IRR',
      'trading_result:IRR',
      'suspense:IRR',
      'rounding:IRR',
      'capital:IRR',
      'capital:XAU750_MG',
      'capital:EMAMI_PC',
    ]) {
      expect(keys.has(k), k).toBe(true);
    }
  });

  it('ensureCustomerAccounts creates available + reserved_* per unit, idempotently', async () => {
    const customerId = await newCustomer(ctx!.db);
    const first = await ledger.ensureCustomerAccounts(customerId);
    const second = await ledger.ensureCustomerAccounts(customerId);
    expect(first.byKey.size).toBe(9);
    expect([...second.byKey.entries()].sort()).toEqual([...first.byKey.entries()].sort());
    expect(first.byKey.has('reserved_withdrawal:IRR')).toBe(true);
    expect(first.byKey.has('reserved_delivery:XAU750_MG')).toBe(true);
    expect(first.byKey.has('reserved_withdrawal:XAU750_MG')).toBe(false);
  });

  it('transferHold moves available <-> reserved and refuses to overdraw', async () => {
    const customerId = await newCustomer(ctx!.db);
    await fund(customerId, 'IRR', 1_000n);
    const avail = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
    const reserved = await ledger.getCustomerAccountId(customerId, 'reserved_withdrawal', 'IRR');

    await ledger.transferHold({
      idempotencyKey: uuidv7(),
      customerId,
      unit: 'IRR',
      amount: 400n,
      reason: 'withdrawal',
      direction: 'hold',
      actor: { type: 'customer', id: customerId },
    });
    expect(await ledger.getBalance(avail)).toBe(600n);
    expect(await ledger.getBalance(reserved)).toBe(400n);

    await expect(
      ledger.transferHold({
        idempotencyKey: uuidv7(),
        customerId,
        unit: 'IRR',
        amount: 601n,
        reason: 'withdrawal',
        direction: 'hold',
        actor: { type: 'customer', id: customerId },
      }),
    ).rejects.toBeInstanceOf(InsufficientFundsError);

    await ledger.transferHold({
      idempotencyKey: uuidv7(),
      customerId,
      unit: 'IRR',
      amount: 400n,
      reason: 'withdrawal',
      direction: 'release',
      actor: { type: 'system' },
    });
    expect(await ledger.getBalance(avail)).toBe(1_000n);
    expect(await ledger.getBalance(reserved)).toBe(0n);

    await expect(
      ledger.transferHold({
        idempotencyKey: uuidv7(),
        customerId,
        unit: 'XAU750_MG',
        amount: 1n,
        reason: 'withdrawal',
        direction: 'hold',
        actor: { type: 'system' },
      }),
    ).rejects.toBeInstanceOf(InvalidJournalError);
  });

  it('replaying an idempotency key creates no new journal (invariant 4)', async () => {
    const customerId = await newCustomer(ctx!.db);
    await fund(customerId, 'IRR', 50n);
    const avail = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
    const bank = await ledger.getCompanyAccountId('customer_funds_bank', 'IRR');
    const input = {
      idempotencyKey: uuidv7(),
      type: 'DEPOSIT', // the customer-funds guard (P5-1) allows only real deposit-shaped types
      actor: { type: 'system' as const },
      lines: [
        { accountId: bank, unit: 'IRR' as const, side: 'debit' as const, amount: 25n },
        { accountId: avail, unit: 'IRR' as const, side: 'credit' as const, amount: 25n },
      ],
    };
    const before = await ctx!.db.selectFrom('ledger_journals').select(sql<bigint>`count(*)`.as('n')).executeTakeFirstOrThrow();
    const a = await ledger.postJournal(input);
    const replays = await Promise.all([ledger.postJournal(input), ledger.postJournal(input), ledger.postJournal(input)]);
    const after = await ctx!.db.selectFrom('ledger_journals').select(sql<bigint>`count(*)`.as('n')).executeTakeFirstOrThrow();
    expect(a.replayed).toBe(false);
    expect(replays.every((r) => r.replayed && r.journalId === a.journalId)).toBe(true);
    expect(after.n - before.n).toBe(1n);
    expect(await ledger.getBalance(avail)).toBe(75n);

    await expect(
      ledger.postJournal({
        ...input,
        lines: [
          { accountId: bank, unit: 'IRR', side: 'debit', amount: 26n },
          { accountId: avail, unit: 'IRR', side: 'credit', amount: 26n },
        ],
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it('journals and entries are append-only for every role', async () => {
    const customerId = await newCustomer(ctx!.db);
    await fund(customerId, 'IRR', 5n);
    const upd = sql`UPDATE ledger_entries SET amount = amount + 1`;
    await expect(upd.execute(ctx!.db)).rejects.toThrow(/append-only/);
    await expect(sql`DELETE FROM ledger_entries`.execute(ctx!.db)).rejects.toThrow(/append-only/);
    await expect(sql`UPDATE ledger_journals SET type = 'X'`.execute(ctx!.db)).rejects.toThrow(/append-only/);
    await expect(sql`DELETE FROM ledger_journals`.execute(ctx!.db)).rejects.toThrow(/append-only/);
    await expect(sql`TRUNCATE ledger_entries`.execute(ctx!.db)).rejects.toThrow(/append-only/);
  });

  it('rejects an unbalanced journal at commit (deferred constraint)', async () => {
    const customerId = await newCustomer(ctx!.db);
    const avail = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
    const tp = await ledger.getCompanyAccountId('trading_position_irr', 'IRR');
    const client = await ctx!.pool.connect();
    try {
      await client.query('BEGIN');
      const j = await client.query<{ id: string }>(
        `INSERT INTO ledger_journals (type, idempotency_key, actor_type) VALUES ('BAD', $1, 'system') RETURNING id`,
        [uuidv7()],
      );
      const journalId = j.rows[0]!.id;
      await client.query(
        `INSERT INTO ledger_entries (journal_id, account_id, unit, side, amount) VALUES ($1, $2, 'IRR', 'debit', 10), ($1, $3, 'IRR', 'credit', 9)`,
        [journalId, tp, avail],
      );
      await expect(client.query('COMMIT')).rejects.toThrow(/ledger_unbalanced_journal/);
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
    expect(await ledger.getBalance(avail)).toBe(0n);
  });

  it('refuses entries whose unit differs from the account unit', async () => {
    const customerId = await newCustomer(ctx!.db);
    const availGold = await ledger.getCustomerAccountId(customerId, 'available', 'XAU750_MG');
    const tp = await ledger.getCompanyAccountId('trading_position_irr', 'IRR');
    await expect(
      ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'BAD_UNIT',
        actor: { type: 'system' },
        lines: [
          { accountId: tp, unit: 'IRR', side: 'debit', amount: 1n },
          { accountId: availGold, unit: 'IRR', side: 'credit', amount: 1n },
        ],
      }),
    ).rejects.toBeInstanceOf(InvalidJournalError);
  });

  it('reverseJournal restores balances and a journal can be reversed once', async () => {
    const customerId = await newCustomer(ctx!.db);
    await fund(customerId, 'IRR', 100n);
    const avail = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
    const bank = await ledger.getCompanyAccountId('customer_funds_bank', 'IRR');
    const original = await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'DEPOSIT', // the customer-funds guard (P5-1) allows only real deposit-shaped types
      actor: { type: 'system' },
      lines: [
        { accountId: bank, unit: 'IRR', side: 'debit', amount: 40n },
        { accountId: avail, unit: 'IRR', side: 'credit', amount: 40n },
      ],
    });
    expect(await ledger.getBalance(avail)).toBe(140n);
    const reversal = await ledger.reverseJournal({
      idempotencyKey: uuidv7(),
      journalId: original.journalId,
      actor: { type: 'staff', id: uuidv7() },
    });
    expect(reversal.replayed).toBe(false);
    expect(await ledger.getBalance(avail)).toBe(100n);
    await expect(
      ledger.reverseJournal({ idempotencyKey: uuidv7(), journalId: original.journalId, actor: { type: 'system' } }),
    ).rejects.toThrow();
    expect(await ledger.getBalance(avail)).toBe(100n);
  });

  it('coverage guard rejects a journal that pushes liabilities above the vault (invariant 6, subset)', async () => {
    const db = ctx!.db;
    const vault = await ledger.getCompanyAccountId('vault_gold', 'XAU750_MG');
    const capital = await ledger.getCompanyAccountId('capital', 'XAU750_MG');
    const tp = await ledger.getCompanyAccountId('trading_position_xau', 'XAU750_MG');
    const c1 = await newCustomer(db);
    const c2 = await newCustomer(db);
    const a1 = await ledger.getCustomerAccountId(c1, 'available', 'XAU750_MG');
    const a2 = await ledger.getCustomerAccountId(c2, 'available', 'XAU750_MG');

    const liabilitiesBefore = (await ledger.getBalance(a1)) + (await ledger.getBalance(a2));
    expect(liabilitiesBefore).toBe(0n);
    const existing = await db
      .selectFrom('ledger_account_balances as b')
      .innerJoin('ledger_accounts as a', 'a.id', 'b.account_id')
      .select(sql<bigint>`COALESCE(SUM(b.balance), 0)::bigint`.as('total'))
      .where('a.owner_type', '=', 'customer')
      .where('a.unit', '=', 'XAU750_MG')
      .executeTakeFirstOrThrow();
    const vaultBefore = await ledger.getBalance(vault);
    const headroom = vaultBefore - existing.total;

    // put 10 g into the vault above all existing liabilities
    await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_VAULT_IN',
      actor: { type: 'system' },
      lines: [
        { accountId: vault, unit: 'XAU750_MG', side: 'debit', amount: 10_000n },
        { accountId: capital, unit: 'XAU750_MG', side: 'credit', amount: 10_000n },
      ],
    });
    const room = headroom + 10_000n;

    const credit = (accountId: string, amount: bigint) => ({
      idempotencyKey: uuidv7(),
      type: 'TEST_CREDIT_GOLD',
      actor: { type: 'system' as const },
      enforceCoverage: true,
      lines: [
        { accountId: tp, unit: 'XAU750_MG' as const, side: 'debit' as const, amount },
        { accountId, unit: 'XAU750_MG' as const, side: 'credit' as const, amount },
      ],
    });

    await ledger.postJournal(credit(a1, room - 1_000n));
    await ledger.postJournal(credit(a2, 1_000n)); // exactly 100% coverage is allowed
    await expect(ledger.postJournal(credit(a2, 1n))).rejects.toBeInstanceOf(CoverageBreachError);
    expect(await ledger.getBalance(a2)).toBe(1_000n);
  });

  it('hold -> complete vs hold -> release leave exactly one terminal outcome (invariant 5, subset)', async () => {
    const db = ctx!.db;
    const trials = 12;
    const results = await Promise.all(
      Array.from({ length: trials }, async () => {
        const customerId = await newCustomer(db);
        await fund(customerId, 'IRR', 1_000n);
        await ledger.transferHold({
          idempotencyKey: uuidv7(),
          customerId,
          unit: 'IRR',
          amount: 1_000n,
          reason: 'order',
          direction: 'hold',
          actor: { type: 'system' },
        });
        const avail = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
        const reserved = await ledger.getCustomerAccountId(customerId, 'reserved_order', 'IRR');
        const tp = await ledger.getCompanyAccountId('trading_position_irr', 'IRR');

        const complete = ledger.postJournal({
          idempotencyKey: uuidv7(),
          type: 'ORDER_COMPLETE',
          actor: { type: 'system' },
          lines: [
            { accountId: reserved, unit: 'IRR', side: 'debit', amount: 1_000n },
            { accountId: tp, unit: 'IRR', side: 'credit', amount: 1_000n },
          ],
        });
        const release = ledger.transferHold({
          idempotencyKey: uuidv7(),
          customerId,
          unit: 'IRR',
          amount: 1_000n,
          reason: 'order',
          direction: 'release',
          actor: { type: 'system' },
        });
        const [c, r] = await Promise.allSettled([complete, release]);
        return {
          c,
          r,
          availAfter: await ledger.getBalance(avail),
          reservedAfter: await ledger.getBalance(reserved),
        };
      }),
    );
    for (const { c, r, availAfter, reservedAfter } of results) {
      const fulfilled = [c, r].filter((x) => x.status === 'fulfilled').length;
      expect(fulfilled).toBe(1);
      const rejected = [c, r].find((x) => x.status === 'rejected');
      expect(rejected && (rejected as PromiseRejectedResult).reason).toBeInstanceOf(InsufficientFundsError);
      expect(reservedAfter).toBe(0n);
      expect(availAfter === 0n || availAfter === 1_000n).toBe(true);
      expect(c.status === 'fulfilled' ? availAfter === 0n : availAfter === 1_000n).toBe(true);
    }
    expect(await ledger.verifyBalances()).toEqual([]);
  });
});
