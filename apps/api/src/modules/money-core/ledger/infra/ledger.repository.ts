import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import {
  CUSTOMER_ACCOUNT_LAYOUT,
  LEDGER_UNITS,
  type CustomerAccountKind,
  type EntrySide,
  type JournalLine,
  type LedgerUnit,
} from '../domain/ledger.domain.js';

export interface LockedAccount {
  accountId: string;
  unit: LedgerUnit;
  balance: bigint;
  canGoNegative: boolean;
  normalSide: EntrySide;
}

export interface JournalRow {
  id: string;
  humanNumber: bigint;
  type: string;
  actorType: 'customer' | 'staff' | 'system';
  actorId: string | null;
  causationType: string | null;
  causationId: string | null;
  reversesJournalId: string | null;
}

export interface LedgerAccountRef {
  id: string;
  kind: string;
  unit: LedgerUnit;
}

/** SQL for the ledger. Every method takes the caller's transaction handle. */
export class LedgerRepository {
  async findJournalByKey(db: Db, idempotencyKey: string): Promise<JournalRow | undefined> {
    const row = await db
      .selectFrom('ledger_journals')
      .select([
        'id',
        'human_number',
        'type',
        'actor_type',
        'actor_id',
        'causation_type',
        'causation_id',
        'reverses_journal_id',
      ])
      .where('idempotency_key', '=', idempotencyKey)
      .executeTakeFirst();
    return row && this.toJournalRow(row);
  }

  async findJournalById(db: Db, id: string): Promise<JournalRow | undefined> {
    const row = await db
      .selectFrom('ledger_journals')
      .select([
        'id',
        'human_number',
        'type',
        'actor_type',
        'actor_id',
        'causation_type',
        'causation_id',
        'reverses_journal_id',
      ])
      .where('id', '=', id)
      .executeTakeFirst();
    return row && this.toJournalRow(row);
  }

  private toJournalRow(row: {
    id: string;
    human_number: bigint;
    type: string;
    actor_type: 'customer' | 'staff' | 'system';
    actor_id: string | null;
    causation_type: string | null;
    causation_id: string | null;
    reverses_journal_id: string | null;
  }): JournalRow {
    return {
      id: row.id,
      humanNumber: row.human_number,
      type: row.type,
      actorType: row.actor_type,
      actorId: row.actor_id,
      causationType: row.causation_type,
      causationId: row.causation_id,
      reversesJournalId: row.reverses_journal_id,
    };
  }

  async findEntries(db: Db, journalId: string): Promise<JournalLine[]> {
    const rows = await db
      .selectFrom('ledger_entries')
      .select(['account_id', 'unit', 'side', 'amount'])
      .where('journal_id', '=', journalId)
      .orderBy('id')
      .execute();
    return rows.map((r) => ({ accountId: r.account_id, unit: r.unit, side: r.side, amount: r.amount }));
  }

  /** Inserts the journal header; returns undefined when the idempotency key already exists. */
  async insertJournal(
    db: Db,
    values: {
      idempotencyKey: string;
      type: string;
      causationType: string | null;
      causationId: string | null;
      actorType: 'customer' | 'staff' | 'system';
      actorId: string | null;
      reversesJournalId: string | null;
    },
  ): Promise<{ id: string; humanNumber: bigint } | undefined> {
    const row = await db
      .insertInto('ledger_journals')
      .values({
        idempotency_key: values.idempotencyKey,
        type: values.type,
        causation_type: values.causationType,
        causation_id: values.causationId,
        actor_type: values.actorType,
        actor_id: values.actorId,
        reverses_journal_id: values.reversesJournalId,
      })
      .onConflict((oc) => oc.column('idempotency_key').doNothing())
      .returning(['id', 'human_number'])
      .executeTakeFirst();
    return row && { id: row.id, humanNumber: row.human_number };
  }

  /**
   * Lock the balance rows `FOR UPDATE` in ascending account-id order and return them.
   * (Locks are taken in ORDER BY order, which is what prevents lock-order deadlocks.)
   */
  async lockAccounts(db: Db, accountIds: readonly string[]): Promise<Map<string, LockedAccount>> {
    const ids = [...new Set(accountIds)];
    const balances = await db
      .selectFrom('ledger_account_balances')
      .select(['account_id', 'unit', 'balance', 'can_go_negative'])
      .where('account_id', 'in', ids)
      .orderBy('account_id', 'asc')
      .forUpdate()
      .execute();
    const sides = await db
      .selectFrom('ledger_accounts')
      .select(['id', 'normal_side'])
      .where('id', 'in', ids)
      .execute();
    const sideById = new Map(sides.map((s) => [s.id, s.normal_side]));
    const result = new Map<string, LockedAccount>();
    for (const b of balances) {
      const normalSide = sideById.get(b.account_id);
      if (normalSide === undefined) {
        continue;
      }
      result.set(b.account_id, {
        accountId: b.account_id,
        unit: b.unit,
        balance: b.balance,
        canGoNegative: b.can_go_negative,
        normalSide,
      });
    }
    return result;
  }

  async insertEntries(db: Db, journalId: string, lines: readonly JournalLine[]): Promise<void> {
    await db
      .insertInto('ledger_entries')
      .values(
        lines.map((l) => ({
          journal_id: journalId,
          account_id: l.accountId,
          unit: l.unit,
          side: l.side,
          amount: l.amount,
        })),
      )
      .execute();
  }

  /** Per-unit advisory lock that serialises coverage checks. */
  async lockCoverage(db: Db, unit: LedgerUnit): Promise<void> {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ledger-coverage:${unit}`}, 0))`.execute(db);
  }

  async coverage(db: Db, unit: 'XAU750_MG' | 'EMAMI_PC'): Promise<{ vault: bigint; liabilities: bigint }> {
    const vaultKind = unit === 'XAU750_MG' ? 'vault_gold' : 'vault_coin';
    const vault = await db
      .selectFrom('ledger_account_balances as b')
      .innerJoin('ledger_accounts as a', 'a.id', 'b.account_id')
      .select('b.balance')
      .where('a.owner_type', '=', 'company')
      .where('a.kind', '=', vaultKind)
      .where('a.unit', '=', unit)
      .executeTakeFirst();
    const liabilities = await db
      .selectFrom('ledger_account_balances as b')
      .innerJoin('ledger_accounts as a', 'a.id', 'b.account_id')
      .select(sql<bigint>`COALESCE(SUM(b.balance), 0)::bigint`.as('total'))
      .where('a.owner_type', '=', 'customer')
      .where('a.unit', '=', unit)
      .executeTakeFirstOrThrow();
    return { vault: vault?.balance ?? 0n, liabilities: liabilities.total };
  }

  async findCompanyAccount(db: Db, kind: string, unit: LedgerUnit): Promise<string | undefined> {
    const row = await db
      .selectFrom('ledger_accounts')
      .select('id')
      .where('owner_type', '=', 'company')
      .where('kind', '=', kind)
      .where('unit', '=', unit)
      .executeTakeFirst();
    return row?.id;
  }

  async findCustomerAccounts(db: Db, customerId: string): Promise<LedgerAccountRef[]> {
    const rows = await db
      .selectFrom('ledger_accounts')
      .select(['id', 'kind', 'unit'])
      .where('owner_type', '=', 'customer')
      .where('owner_id', '=', customerId)
      .execute();
    return rows;
  }

  async insertCustomerAccounts(db: Db, customerId: string): Promise<void> {
    const values = LEDGER_UNITS.flatMap((unit) =>
      CUSTOMER_ACCOUNT_LAYOUT[unit].map((kind: CustomerAccountKind) => ({
        owner_type: 'customer' as const,
        owner_id: customerId,
        kind,
        unit,
        normal_side: 'credit' as const,
        can_go_negative: false,
      })),
    );
    await db
      .insertInto('ledger_accounts')
      .values(values)
      .onConflict((oc) =>
        oc.columns(['owner_id', 'kind', 'unit']).where('owner_type', '=', 'customer').doNothing(),
      )
      .execute();
  }

  async getBalance(db: Db, accountId: string): Promise<bigint | undefined> {
    const row = await db
      .selectFrom('ledger_account_balances')
      .select('balance')
      .where('account_id', '=', accountId)
      .executeTakeFirst();
    return row?.balance;
  }
}
