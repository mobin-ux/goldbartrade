import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type HandStatement, type HandStatementDraft } from '@sharghi/contracts';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { BankLedgerKind, JsonValue, StatementDirection } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { StatementImportService } from '../../../customer-access/payments/application/statement-import.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { checkStatement } from '../domain/bank-statement.js';
import { BankStatementService, type ManualMatchKind, type ReconciliationActor } from './bank-statement.service.js';

const MAX_LINES = 2_000;

interface Period {
  kind: BankLedgerKind;
  bankCode: string;
  from: Date;
  to: Date;
  /** Null for the account's first statement. */
  opening: bigint | null;
}

interface Item {
  ref: string;
  /** A line already on file joins the statement; a recorded movement gets a new line. */
  source: { rowId: string } | { movement: { kind: ManualMatchKind; id: string } };
  kind: HandStatementDraft['lines'][number]['kind'];
  direction: StatementDirection;
  amountIrr: bigint;
  trackingNumber: string | null;
  at: Date;
  later: boolean;
}

/**
 * A day's bank statement recorded by hand (P6-63), for a company without bank files: staff read the
 * closing balance in mobile banking and confirm which recorded movements the bank shows. Figures of
 * those movements come from our own records; only the balance and movements the bank alone knows are
 * typed. Opening + in − out must equal the closing balance to the Rial, or nothing is stored, so a
 * credit nobody paid shows up as a difference. The result is an ordinary statement: matching, cases,
 * the balance proof and the second approval of the day close all apply unchanged. Never posts.
 */
@Injectable()
export class HandStatementService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(BankStatementService) private readonly statements: BankStatementService,
    @Inject(StatementImportService) private readonly lines: StatementImportService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async draft(companyIban: string, date: string): Promise<HandStatementDraft> {
    const period = await this.period(this.db, companyIban, date);
    if ('status' in period) throw new ApiException(period.status, period.code, period.message);
    const items = await this.items(this.db, companyIban, period);
    return {
      companyIban,
      periodFrom: period.from.toISOString(),
      periodTo: period.to.toISOString(),
      openingBalanceIrr: period.opening?.toString() ?? null,
      lines: items.map((i) => ({
        ref: i.ref,
        kind: i.kind,
        direction: i.direction,
        amountIrr: i.amountIrr.toString(),
        trackingNumber: i.trackingNumber,
        at: i.at.toISOString(),
        later: i.later,
      })),
    };
  }

  async record(trx: Db, staff: ReconciliationActor, body: HandStatement, meta: RequestMeta): Promise<HandlerResult> {
    // The same lock as an import and as the overlap trigger: one statement of an account at a time.
    await sql`SELECT pg_advisory_xact_lock(hashtext(${'bank_statements:' + body.companyIban}))`.execute(trx);
    const period = await this.period(trx, body.companyIban, body.date);
    if ('status' in period) return refusal(period.status, period.code, period.message);
    const opening = period.opening ?? (body.openingBalanceIrr === null ? null : BigInt(body.openingBalanceIrr));
    if (opening === null) return refusal(400, ErrorCode.STATEMENT_INVALID, 'The first statement of an account needs its opening balance');

    const known = new Map((await this.items(trx, body.companyIban, period)).map((i) => [i.ref, i]));
    const chosen = [...new Set(body.lines)].map((ref) => known.get(ref));
    if (chosen.some((i) => i === undefined)) return refusal(409, ErrorCode.ILLEGAL_STATE, 'The recorded movements have changed: load the day again');
    const items = chosen as Item[];

    const last = new Date(period.to.getTime() - 1);
    const inside = (at: Date): Date => (at < period.from ? period.from : at > last ? last : at);
    // Mobile banking may show no number; ours only has to be unique, and says it was made by hand.
    const own = (): string => `HAND-${uuidv7()}`;
    const adopt: string[] = [];
    const movements: Array<{ kind: ManualMatchKind; id: string }> = [];
    const fresh = [];
    for (const i of items) {
      if ('rowId' in i.source) {
        adopt.push(i.source.rowId);
        continue;
      }
      movements.push(i.source.movement);
      fresh.push({ trackingNumber: i.trackingNumber ?? own(), direction: i.direction, amountIrr: i.amountIrr, occurredAt: inside(i.at), counterpartyRef: null, companyIban: body.companyIban });
    }
    for (const o of body.otherLines) {
      fresh.push({ trackingNumber: o.trackingNumber ?? own(), direction: o.direction, amountIrr: BigInt(o.amountIrr), occurredAt: last, counterpartyRef: null, companyIban: body.companyIban });
    }
    const header = { companyIban: body.companyIban, periodFrom: period.from, periodTo: period.to, openingBalanceIrr: opening, closingBalanceIrr: BigInt(body.closingBalanceIrr) };
    const adopted = items.filter((i) => 'rowId' in i.source).map((i) => ({ trackingNumber: i.trackingNumber!, direction: i.direction, amountIrr: i.amountIrr, occurredAt: inside(i.at), companyIban: body.companyIban }));
    const check = checkStatement(header, [...adopted, ...fresh]);
    if (!check.ok) return refusal(400, ErrorCode.STATEMENT_INVALID, check.message);

    const statement = await trx
      .insertInto('bank_statements')
      .values({
        company_iban: body.companyIban,
        bank_code: period.bankCode,
        ledger_kind: period.kind,
        period_from: period.from,
        period_to: period.to,
        opening_balance_irr: opening,
        closing_balance_irr: header.closingBalanceIrr,
        credit_total_irr: check.totals.creditTotalIrr,
        debit_total_irr: check.totals.debitTotalIrr,
        line_count: adopted.length + fresh.length,
        file_sha256: createHash('sha256').update(JSON.stringify([period.from, period.to, opening.toString(), body]), 'utf8').digest('hex'),
        imported_by: staff.id,
        source: 'MANUAL',
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const stored = await this.lines.storeHandLines(trx, staff.id, statement.id, adopt, fresh);
    if (!stored.ok) throw new ApiException(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, `This account already has a line with tracking number ${stored.trackingNumber}`);
    const matched = await this.statements.matchLines(trx, statement);
    // A movement recorded without a tracking number has nothing to match on, but staff just named it.
    const open = new Set((await trx.selectFrom('bank_statement_rows').select('id').where('statement_id', '=', statement.id).where('matched_journal_id', 'is', null).execute()).map((r) => r.id));
    for (const [n, movement] of movements.entries()) {
      const id = stored.ids[n]!;
      if (!open.has(id)) continue;
      const outcome = await this.statements.matchManually(trx, id, movement, staff.id);
      if (!outcome.matched) throw new ApiException(409, ErrorCode.ILLEGAL_STATE, `A recorded movement can no longer be matched (${outcome.reason}): load the day again`);
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'bank_statement.recorded_by_hand',
        entityType: 'bank_statement',
        entityId: statement.id,
        after: {
          companyIban: body.companyIban,
          periodFrom: period.from.toISOString(),
          periodTo: period.to.toISOString(),
          closingBalanceIrr: body.closingBalanceIrr,
          lines: statement.line_count,
          matched: matched + movements.filter((_, n) => open.has(stored.ids[n]!)).length,
          // what the bank showed and we could not name, and what we had recorded and it did not show
          otherLines: body.otherLines.length,
          notInBank: [...known.values()].filter((i) => !i.later && !items.includes(i)).length,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    const ids = stored.candidateDepositIds;
    return okResult(201, (await this.statements.detail(statement.id, trx)) as unknown as JsonValue, () => this.lines.recheckDeposits(ids));
  }

  /** The day's window, reaching back to the end of the account's last statement so no day is skipped. */
  private async period(db: Db, companyIban: string, date: string): Promise<Period | { status: number; code: ErrorCode; message: string }> {
    const account = await this.statements.companyAccount(db, companyIban);
    if (!account) return { status: 400, code: ErrorCode.STATEMENT_INVALID, message: 'companyIban is not a company bank account' };
    const real = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== date) return { status: 400, code: ErrorCode.VALIDATION, message: 'Not a real date' };
    const { rows } = await sql<{ day_from: Date; day_to: Date; ended: boolean }>`
      SELECT day_from, day_to, day_to <= now() AS ended FROM (
        SELECT COALESCE((SELECT cutoff_from FROM business_days WHERE business_date = ${date}::date), (${date}::date)::timestamp AT TIME ZONE 'Asia/Tehran') AS day_from,
               COALESCE((SELECT cutoff_to FROM business_days WHERE business_date = ${date}::date), (${date}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran') AS day_to) d`.execute(db);
    const day = rows[0]!;
    if (!day.ended) return { status: 409, code: ErrorCode.RECONCILIATION_TOO_EARLY, message: `${date} has not ended yet` };
    const covered = await db
      .selectFrom('bank_statements')
      .select('id')
      .where('company_iban', '=', companyIban)
      .where('period_from', '<', day.day_to)
      .where('period_to', '>', day.day_from)
      .executeTakeFirst();
    if (covered) return { status: 409, code: ErrorCode.STATEMENT_PERIOD_OVERLAP, message: 'This account already has a statement for this day' };
    const previous = await db
      .selectFrom('bank_statements')
      .select(['period_to', 'closing_balance_irr'])
      .where('company_iban', '=', companyIban)
      .where('period_to', '<=', day.day_from)
      .orderBy('period_to', 'desc')
      .limit(1)
      .executeTakeFirst();
    return { kind: account.kind, bankCode: account.bankCode, from: previous?.period_to ?? day.day_from, to: day.day_to, opening: previous?.closing_balance_irr ?? null };
  }

  /**
   * What the bank should show in the period: lines already on file for this account, and movements
   * whose journal moved its ledger account and that no line carries yet. Older ones are listed until
   * the bank shows them; ones recorded after the period are marked, for a payout noted past midnight.
   */
  private async items(db: Db, companyIban: string, p: Period): Promise<Item[]> {
    // Earlier lines the bank had not shown yet are offered again, back to the account's first statement.
    const first = await db.selectFrom('bank_statements').select((eb) => eb.fn.min('period_from').as('at')).where('company_iban', '=', companyIban).executeTakeFirst();
    const rows = await db
      .selectFrom('bank_statement_rows')
      .select(['id', 'direction', 'amount_irr', 'tracking_number', 'occurred_at', 'matched_deposit_id'])
      .where('company_iban', '=', companyIban)
      .where('statement_id', 'is', null)
      .where('occurred_at', '>=', first?.at ?? p.from)
      .where('occurred_at', '<', p.to)
      .limit(MAX_LINES + 1)
      .execute();
    const { rows: moved } = await sql<{ kind: ManualMatchKind; id: string; tracking: string | null; at: Date; net: bigint }>`
      WITH m AS (
        SELECT 'withdrawal'::text AS kind, w.id, w.settle_journal_id AS journal_id, NULL::text AS iban, w.paid_bank_code AS bank, w.paid_tracking_number AS tracking
          FROM withdrawals w WHERE w.settle_journal_id IS NOT NULL
        UNION ALL
        SELECT 'deposit', d.id, d.journal_id, ra.iban, NULL, d.tracking_number
          FROM deposits d JOIN company_receiving_accounts ra ON ra.id = d.receiving_account_id
         WHERE d.state = 'APPROVED' AND d.statement_check = 'WAIVED' AND d.statement_row_id IS NULL
        UNION ALL
        SELECT 'treasury_transfer', t.id, t.journal_id, CASE WHEN ${p.kind} = 'customer_funds_bank' THEN cf.iban ELSE op.iban END, NULL, t.tracking_number
          FROM treasury_transfers t
          JOIN company_receiving_accounts cf ON cf.id = t.customer_funds_account_id
          JOIN company_operating_accounts op ON op.id = t.operating_account_id
         WHERE t.journal_id IS NOT NULL
        UNION ALL
        SELECT 'expense', e.id, e.journal_id, op.iban, NULL, e.tracking_number
          FROM expenses e JOIN company_operating_accounts op ON op.id = e.operating_account_id
        UNION ALL
        SELECT 'capital_movement', c.id, c.journal_id, op.iban, NULL, c.tracking_number
          FROM capital_movements c JOIN company_operating_accounts op ON op.id = c.operating_account_id
        UNION ALL
        SELECT 'hedge_cash_leg', l.id, l.journal_id, op.iban, NULL, l.tracking_number
          FROM hedge_cash_legs l LEFT JOIN company_operating_accounts op ON op.id = l.operating_account_id
         WHERE l.journal_id IS NOT NULL),
      moved AS (
        SELECT m.kind, m.id, m.journal_id, m.tracking, j.created_at AS at,
               SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END)::bigint AS net
          FROM m
          JOIN ledger_journals j ON j.id = m.journal_id
          JOIN ledger_entries e ON e.journal_id = j.id
          JOIN ledger_accounts a ON a.id = e.account_id
         WHERE a.owner_type = 'company' AND a.kind = ${p.kind} AND a.unit = 'IRR'
           AND (m.iban IS NULL OR m.iban = ${companyIban}) AND (m.bank IS NULL OR m.bank = ${p.bankCode})
           AND j.created_at >= LEAST(${p.from}::timestamptz, (SELECT min(period_from) FROM bank_statements WHERE ledger_kind = ${p.kind}))
         GROUP BY m.kind, m.id, m.journal_id, m.tracking, j.created_at)
      SELECT kind, id, tracking, at, net FROM moved
       WHERE net <> 0
         AND NOT EXISTS (SELECT 1 FROM bank_statement_rows r
                          WHERE r.direction = CASE WHEN net > 0 THEN 'CREDIT' ELSE 'DEBIT' END
                            AND (r.matched_journal_id = moved.journal_id OR (r.company_iban = ${companyIban} AND r.tracking_number = moved.tracking)))
       LIMIT ${MAX_LINES + 1}`.execute(db);
    const items: Item[] = [
      ...rows.map(
        (r): Item => ({
          ref: `line:${r.id}`,
          source: { rowId: r.id },
          kind: r.matched_deposit_id === null ? 'bank_line' : 'deposit',
          direction: r.direction,
          amountIrr: r.amount_irr,
          trackingNumber: r.tracking_number,
          at: r.occurred_at,
          later: false,
        }),
      ),
      ...moved.map(
        (m): Item => ({
          ref: `${m.kind}:${m.id}`,
          source: { movement: { kind: m.kind, id: m.id } },
          kind: m.kind,
          direction: m.net > 0n ? 'CREDIT' : 'DEBIT',
          amountIrr: m.net > 0n ? m.net : -m.net,
          trackingNumber: m.tracking,
          at: m.at,
          later: m.at >= p.to,
        }),
      ),
    ];
    if (items.length > MAX_LINES) throw new ApiException(409, ErrorCode.STATEMENT_INVALID, 'Too many movements for one statement: record an earlier day first');
    return items.sort((a, b) => a.at.getTime() - b.at.getTime() || (a.ref < b.ref ? -1 : 1));
  }
}
