import fc from 'fast-check';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertCustomer, setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { LedgerService } from './application/ledger.service.js';
import {
  InsufficientFundsError,
  LEDGER_UNITS,
  type JournalLine,
  type LedgerUnit,
} from './domain/ledger.domain.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[ledger.property] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface JournalSpec {
  unit: LedgerUnit;
  debits: Array<{ account: number; amount: number }>;
  credits: Array<{ account: number; amount: number }>;
}

/** Random multi-line journal in ONE unit that balances by construction. */
const lineArb = fc.record({ account: fc.nat(1000), amount: fc.integer({ min: 1, max: 400 }) });
const journalSpecArb: fc.Arbitrary<JournalSpec> = fc.record({
  unit: fc.constantFrom(...LEDGER_UNITS),
  debits: fc.array(lineArb, { minLength: 1, maxLength: 3 }),
  credits: fc.array(lineArb, { minLength: 1, maxLength: 3 }),
});

describe.skipIf(ctx === null)('ledger properties (real PostgreSQL, concurrent random journals)', () => {
  let ledger: LedgerService;
  const accountsByUnit = new Map<LedgerUnit, string[]>();

  beforeAll(async () => {
    ledger = new LedgerService(ctx!.db);
    const customers: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      customers.push(await insertCustomer(ctx!.db, `+98913000${String(i).padStart(4, '0')}`));
    }
    const tpKinds: Record<LedgerUnit, string> = {
      IRR: 'trading_position_irr',
      XAU750_MG: 'trading_position_xau',
      EMAMI_PC: 'trading_position_emami',
    };
    for (const unit of LEDGER_UNITS) {
      const ids: string[] = [];
      for (const customerId of customers) {
        const accounts = await ledger.ensureCustomerAccounts(customerId);
        for (const [key, id] of accounts.byKey) {
          if (key.endsWith(`:${unit}`)) {
            ids.push(id);
          }
        }
      }
      // company accounts that may go negative, to give customers someone to trade with
      ids.push(await ledger.getCompanyAccountId(tpKinds[unit], unit));
      ids.push(await ledger.getCompanyAccountId('capital', unit));
      accountsByUnit.set(unit, ids);

      // seed every customer account with a starting balance from the trading position
      const tp = await ledger.getCompanyAccountId(tpKinds[unit], unit);
      for (const id of ids.slice(0, -2)) {
        await ledger.postJournal({
          idempotencyKey: uuidv7(),
          type: 'TEST_SEED',
          actor: { type: 'system' },
          lines: [
            { accountId: tp, unit, side: 'debit', amount: 300n },
            { accountId: id, unit, side: 'credit', amount: 300n },
          ],
        });
      }
    }
  });

  afterAll(async () => {
    await ctx?.close();
  });

  function toLines(spec: JournalSpec): JournalLine[] | null {
    const ids = accountsByUnit.get(spec.unit)!;
    const pick = (n: number): string => ids[n % ids.length]!;
    const debitTotal = spec.debits.reduce((s, l) => s + l.amount, 0);
    const creditTotal = spec.credits.reduce((s, l) => s + l.amount, 0);
    const lines: JournalLine[] = [
      ...spec.debits.map((l) => ({ accountId: pick(l.account), unit: spec.unit, side: 'debit' as const, amount: BigInt(l.amount) })),
      ...spec.credits.map((l) => ({ accountId: pick(l.account), unit: spec.unit, side: 'credit' as const, amount: BigInt(l.amount) })),
    ];
    // top up the lighter side so the journal balances
    if (debitTotal < creditTotal) {
      lines.push({ accountId: pick(spec.debits[0]!.account + 1), unit: spec.unit, side: 'debit', amount: BigInt(creditTotal - debitTotal) });
    } else if (creditTotal < debitTotal) {
      lines.push({ accountId: pick(spec.credits[0]!.account + 1), unit: spec.unit, side: 'credit', amount: BigInt(debitTotal - creditTotal) });
    }
    return lines;
  }

  it('keeps invariants 1-4 under concurrent random balanced journals', async () => {
    const db = ctx!.db;
    await fc.assert(
      fc.asyncProperty(fc.array(journalSpecArb, { minLength: 6, maxLength: 16 }), async (specs) => {
        const attempts = specs.map((spec) => ({ key: uuidv7(), lines: toLines(spec)! }));
        const outcomes = await Promise.allSettled(
          attempts.map((a) =>
            ledger.postJournal({ idempotencyKey: a.key, type: 'PROPERTY_RANDOM', actor: { type: 'system' }, lines: a.lines }),
          ),
        );
        for (const o of outcomes) {
          if (o.status === 'rejected') {
            // the only acceptable refusal is "would overdraw a non-negative account"
            expect(o.reason).toBeInstanceOf(InsufficientFundsError);
          }
        }

        // 1. every unit nets to zero
        const sums = await sql<{ unit: string; net: bigint }>`SELECT * FROM ledger_unit_sums()`.execute(db);
        for (const row of sums.rows) {
          expect(row.net).toBe(0n);
        }

        // 2. no customer account is negative
        const negative = await db
          .selectFrom('ledger_account_balances as b')
          .innerJoin('ledger_accounts as a', 'a.id', 'b.account_id')
          .select('b.account_id')
          .where('a.owner_type', '=', 'customer')
          .where('b.balance', '<', 0n)
          .execute();
        expect(negative).toEqual([]);

        // 3. cached balance == sum of entries
        expect(await ledger.verifyBalances()).toEqual([]);

        // 4. replaying every successful key creates no new journal
        const before = await db.selectFrom('ledger_journals').select(sql<bigint>`count(*)`.as('n')).executeTakeFirstOrThrow();
        const replays = await Promise.all(
          attempts.map((a, i) =>
            outcomes[i]!.status === 'fulfilled'
              ? ledger.postJournal({ idempotencyKey: a.key, type: 'PROPERTY_RANDOM', actor: { type: 'system' }, lines: a.lines })
              : Promise.resolve(null),
          ),
        );
        const after = await db.selectFrom('ledger_journals').select(sql<bigint>`count(*)`.as('n')).executeTakeFirstOrThrow();
        expect(after.n).toBe(before.n);
        for (const r of replays) {
          if (r) {
            expect(r.replayed).toBe(true);
          }
        }
      }),
      { numRuns: 15 },
    );
  }, 120_000);

  it('survives heavy contention on the same two accounts without deadlock', async () => {
    const ids = accountsByUnit.get('IRR')!;
    const a = ids[0]!;
    const b = ids[1]!;
    const tasks = Array.from({ length: 40 }, (_, i) =>
      ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'CONTENTION',
        actor: { type: 'system' },
        // alternate direction so naive lock ordering would deadlock
        lines:
          i % 2 === 0
            ? [
                { accountId: a, unit: 'IRR', side: 'debit', amount: 1n },
                { accountId: b, unit: 'IRR', side: 'credit', amount: 1n },
              ]
            : [
                { accountId: b, unit: 'IRR', side: 'debit', amount: 1n },
                { accountId: a, unit: 'IRR', side: 'credit', amount: 1n },
              ],
      }),
    );
    const settled = await Promise.allSettled(tasks);
    expect(settled.every((s) => s.status === 'fulfilled')).toBe(true);
    expect(await ledger.verifyBalances()).toEqual([]);
  }, 60_000);
});
