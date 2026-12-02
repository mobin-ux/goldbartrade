import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { withTransaction, type Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import {
  AccountNotFoundError,
  assertValidJournalLines,
  balanceDeltas,
  CoverageBreachError,
  fingerprintLines,
  HOLD_ACCOUNT_KIND,
  holdKindSupportsUnit,
  IdempotencyConflictError,
  InsufficientFundsError,
  InvalidJournalError,
  oppositeSide,
  type CustomerAccountKind,
  type HoldReason,
  type JournalActor,
  type JournalCausation,
  type JournalLine,
  type LedgerUnit,
  type PostedJournal,
  type PostJournalInput,
} from '../domain/ledger.domain.js';
import type { CashPosition } from '../domain/cash-position.js';
import { LedgerRepository } from '../infra/ledger.repository.js';

export interface CustomerAccountIds {
  customerId: string;
  /** `${kind}:${unit}` -> account id */
  byKey: ReadonlyMap<string, string>;
}

export interface TransferHoldInput {
  idempotencyKey: string;
  customerId: string;
  unit: LedgerUnit;
  /** Positive integer amount to move. */
  amount: bigint;
  reason: HoldReason;
  /** `hold` moves available -> reserved_*, `release` moves reserved_* -> available. */
  direction: 'hold' | 'release';
  causation?: JournalCausation | undefined;
  actor: JournalActor;
}

export interface ReverseJournalInput {
  idempotencyKey: string;
  journalId: string;
  actor: JournalActor;
  causation?: JournalCausation | undefined;
}

const PG_CHECK_VIOLATION = '23514';

function accountKey(kind: string, unit: string): string {
  return `${kind}:${unit}`;
}

@Injectable()
export class LedgerService {
  private readonly companyAccountCache = new Map<string, string>();

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerRepository) private readonly repo: LedgerRepository = new LedgerRepository(),
  ) {}

  /**
   * Post one journal.
   *
   * With `trx` the journal joins the caller's transaction (the normal path for money use cases, so
   * the order, hold and journal commit together). Without it a transaction is opened here, with
   * bounded retry on serialization failure / deadlock.
   */
  async postJournal(input: PostJournalInput, trx?: Db): Promise<PostedJournal> {
    assertValidJournalLines(input.lines);
    if (trx) {
      return this.postInTransaction(trx, input);
    }
    return withTransaction(this.db, (t) => this.postInTransaction(t, input));
  }

  private async postInTransaction(trx: Db, input: PostJournalInput): Promise<PostedJournal> {
    const existing = await this.repo.findJournalByKey(trx, input.idempotencyKey);
    if (existing) {
      return this.replay(trx, input, existing.id, existing.humanNumber, existing.type);
    }

    const inserted = await this.repo.insertJournal(trx, {
      idempotencyKey: input.idempotencyKey,
      type: input.type,
      causationType: input.causation?.type ?? null,
      causationId: input.causation?.id ?? null,
      actorType: input.actor.type,
      actorId: input.actor.id ?? null,
      reversesJournalId: input.reversesJournalId ?? null,
    });
    if (!inserted) {
      // Lost a race on the idempotency key: the winner has committed by now.
      const winner = await this.repo.findJournalByKey(trx, input.idempotencyKey);
      if (!winner) {
        throw new InvalidJournalError('Idempotency key conflict could not be resolved');
      }
      return this.replay(trx, input, winner.id, winner.humanNumber, winner.type);
    }

    const accounts = await this.repo.lockAccounts(
      trx,
      input.lines.map((l) => l.accountId),
    );
    for (const line of input.lines) {
      const account = accounts.get(line.accountId);
      if (!account) {
        throw new AccountNotFoundError(line.accountId);
      }
      if (account.unit !== line.unit) {
        throw new InvalidJournalError(`Account ${line.accountId} is ${account.unit}, line is ${line.unit}`);
      }
    }

    const deltas = balanceDeltas(input.lines, (id) => {
      const account = accounts.get(id);
      if (!account) {
        throw new AccountNotFoundError(id);
      }
      return account.normalSide;
    });
    for (const [accountId, delta] of deltas) {
      const account = accounts.get(accountId);
      if (account && !account.canGoNegative && account.balance + delta < 0n) {
        throw new InsufficientFundsError(accountId);
      }
    }

    try {
      await this.repo.insertEntries(trx, inserted.id, input.lines);
    } catch (err) {
      if (isPgError(err, PG_CHECK_VIOLATION)) {
        throw new InsufficientFundsError('unknown');
      }
      throw err;
    }

    if (input.enforceCoverage) {
      await this.assertCoverage(trx, input.lines);
    }

    return { journalId: inserted.id, humanNumber: inserted.humanNumber, replayed: false };
  }

  private async replay(
    trx: Db,
    input: PostJournalInput,
    journalId: string,
    humanNumber: bigint,
    type: string,
  ): Promise<PostedJournal> {
    const stored = await this.repo.findEntries(trx, journalId);
    if (type !== input.type || fingerprintLines(stored) !== fingerprintLines(input.lines)) {
      throw new IdempotencyConflictError(input.idempotencyKey);
    }
    return { journalId, humanNumber, replayed: true };
  }

  private async assertCoverage(trx: Db, lines: readonly JournalLine[]): Promise<void> {
    const units = [...new Set(lines.map((l) => l.unit))]
      .filter((u): u is 'XAU750_MG' | 'EMAMI_PC' => u === 'XAU750_MG' || u === 'EMAMI_PC')
      .sort();
    for (const unit of units) {
      await this.repo.lockCoverage(trx, unit);
      const { vault, liabilities } = await this.repo.coverage(trx, unit);
      if (vault < liabilities) {
        throw new CoverageBreachError(unit, vault, liabilities);
      }
    }
  }

  /**
   * Reverse a journal with an opposite-side copy linked via `reverses_journal_id`.
   * The caller (an approved REVERSE_JOURNAL command) is responsible for second approval.
   */
  async reverseJournal(input: ReverseJournalInput, trx?: Db): Promise<PostedJournal> {
    const run = async (t: Db): Promise<PostedJournal> => {
      const original = await this.repo.findJournalById(t, input.journalId);
      if (!original) {
        throw new InvalidJournalError(`Journal ${input.journalId} not found`);
      }
      const entries = await this.repo.findEntries(t, input.journalId);
      return this.postInTransaction(t, {
        idempotencyKey: input.idempotencyKey,
        type: `REVERSAL:${original.type}`,
        causation: input.causation ?? { type: 'ledger_journal', id: original.id },
        actor: input.actor,
        reversesJournalId: original.id,
        lines: entries.map((e) => ({ ...e, side: oppositeSide(e.side) })),
      });
    };
    return trx ? run(trx) : withTransaction(this.db, run);
  }

  /** Create (idempotently) every account a customer needs: available + reserved_* per unit. */
  async ensureCustomerAccounts(customerId: string, trx?: Db): Promise<CustomerAccountIds> {
    const run = async (t: Db): Promise<CustomerAccountIds> => {
      await this.repo.insertCustomerAccounts(t, customerId);
      const rows = await this.repo.findCustomerAccounts(t, customerId);
      return {
        customerId,
        byKey: new Map(rows.map((r) => [accountKey(r.kind, r.unit), r.id])),
      };
    };
    return trx ? run(trx) : withTransaction(this.db, run);
  }

  async getCustomerAccountId(
    customerId: string,
    kind: CustomerAccountKind,
    unit: LedgerUnit,
    trx?: Db,
  ): Promise<string> {
    const accounts = await this.ensureCustomerAccounts(customerId, trx);
    const id = accounts.byKey.get(accountKey(kind, unit));
    if (!id) {
      throw new InvalidJournalError(`Customer accounts have no ${kind} in ${unit}`);
    }
    return id;
  }

  /** Company account id (cached: company accounts are immutable and never deleted). */
  async getCompanyAccountId(kind: string, unit: LedgerUnit, trx?: Db): Promise<string> {
    const key = accountKey(kind, unit);
    const cached = this.companyAccountCache.get(key);
    if (cached) {
      return cached;
    }
    const id = await this.repo.findCompanyAccount(trx ?? this.db, kind, unit);
    if (!id) {
      throw new AccountNotFoundError(`company:${key}`);
    }
    this.companyAccountCache.set(key, id);
    return id;
  }

  /**
   * Move an amount between a customer's `available` account and a `reserved_*` account.
   * A hold is just a ledger transfer; there is no separate hold table.
   */
  async transferHold(input: TransferHoldInput, trx?: Db): Promise<PostedJournal> {
    if (input.amount <= 0n) {
      throw new InvalidJournalError('Hold amount must be positive');
    }
    if (!holdKindSupportsUnit(input.reason, input.unit)) {
      throw new InvalidJournalError(`No ${HOLD_ACCOUNT_KIND[input.reason]} account in ${input.unit}`);
    }
    const run = async (t: Db): Promise<PostedJournal> => {
      const accounts = await this.ensureCustomerAccounts(input.customerId, t);
      const availableId = accounts.byKey.get(accountKey('available', input.unit));
      const reservedId = accounts.byKey.get(accountKey(HOLD_ACCOUNT_KIND[input.reason], input.unit));
      if (!availableId || !reservedId) {
        throw new InvalidJournalError('Customer accounts incomplete');
      }
      // Customer accounts are credit-normal: debit lowers the source, credit raises the target.
      const [from, to] =
        input.direction === 'hold' ? [availableId, reservedId] : [reservedId, availableId];
      return this.postInTransaction(t, {
        idempotencyKey: input.idempotencyKey,
        type: input.direction === 'hold' ? `HOLD_${input.reason.toUpperCase()}` : `RELEASE_${input.reason.toUpperCase()}`,
        causation: input.causation,
        actor: input.actor,
        lines: [
          { accountId: from, unit: input.unit, side: 'debit', amount: input.amount },
          { accountId: to, unit: input.unit, side: 'credit', amount: input.amount },
        ],
      });
    };
    return trx ? run(trx) : withTransaction(this.db, run);
  }

  async getBalance(accountId: string, trx?: Db): Promise<bigint> {
    const balance = await this.repo.getBalance(trx ?? this.db, accountId);
    if (balance === undefined) {
      throw new AccountNotFoundError(accountId);
    }
    return balance;
  }

  /**
   * Locks one balance row (`FOR UPDATE`) and returns it, so a use case can refuse cleanly before
   * posting instead of failing on the non-negative check. The later posting re-locks the same row
   * (a no-op) plus its other accounts in ascending id order.
   */
  async lockBalance(accountId: string, trx: Db): Promise<bigint> {
    const locked = await this.repo.lockAccounts(trx, [accountId]);
    const account = locked.get(accountId);
    if (!account) {
      throw new AccountNotFoundError(accountId);
    }
    return account.balance;
  }

  /** Company Rial position across the two bank accounts (P5-1); see `domain/cash-position.ts`. */
  async cashPosition(trx?: Db): Promise<CashPosition> {
    const db = trx ?? this.db;
    const { rows } = await sql<{ customer_funds: string; operating: string; payable: string; liabilities: string }>`
      SELECT
        COALESCE(SUM(b.balance) FILTER (WHERE a.owner_type = 'company' AND a.kind = 'customer_funds_bank'), 0)::text AS customer_funds,
        COALESCE(SUM(b.balance) FILTER (WHERE a.owner_type = 'company' AND a.kind = 'operating_bank'), 0)::text AS operating,
        COALESCE(SUM(b.balance) FILTER (WHERE a.owner_type = 'company' AND a.kind = 'counterparty_cash_payable'), 0)::text AS payable,
        COALESCE(SUM(b.balance) FILTER (WHERE a.owner_type = 'customer'), 0)::text AS liabilities
        FROM ledger_accounts a
        JOIN ledger_account_balances b ON b.account_id = a.id
       WHERE a.unit = 'IRR'`.execute(db);
    const row = rows[0];
    if (!row) {
      throw new InvalidJournalError('cash position query returned no row');
    }
    return {
      customerFundsBank: BigInt(row.customer_funds),
      operatingBank: BigInt(row.operating),
      counterpartyCashPayable: BigInt(row.payable),
      customerLiabilities: BigInt(row.liabilities),
    };
  }

  /** Accounts whose cached balance differs from the sum of their entries (should always be empty). */
  async verifyBalances(trx?: Db): Promise<Array<{ accountId: string; cached: bigint; computed: bigint }>> {
    const { rows } = await sql<{
      account_id: string;
      cached_balance: bigint;
      computed_balance: bigint;
    }>`SELECT * FROM ledger_verify_balances()`.execute(trx ?? this.db);
    return rows.map((r) => ({ accountId: r.account_id, cached: r.cached_balance, computed: r.computed_balance }));
  }
}

function isPgError(err: unknown, code: string): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === code;
}
