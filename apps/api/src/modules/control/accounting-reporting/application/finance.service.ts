import { Inject, Injectable } from '@nestjs/common';
import { FINANCE_EXPENSE_GROUPS, type FinanceView, type JournalView } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { LedgerUnit } from '../../../../db/types.js';
import { financeTotals, type CompletedOrder, type HedgeTrade } from '../domain/finance.js';

type ExpenseGroup = (typeof FINANCE_EXPENSE_GROUPS)[number];

/**
 * Finance read model (P5-11, P5-28): income, expenses and gold figures of a period, read from the
 * ledger, completed orders and hedge trades. It never writes. A period is whole Tehran business
 * days; everything counts by the time its journal posted.
 */
@Injectable()
export class FinanceService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async finance(from: string, to: string): Promise<FinanceView> {
    const db = this.db;
    const { rows: bounds } = await sql<{ starts: Date; ends: Date }>`
      SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts,
             (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends`.execute(db);
    const { starts, ends } = bounds[0]!;

    const [orders, hedges, commission, expenses, mid, acquired, goldStart, goldEnd] = await Promise.all([
      // completed orders whose completing journal posted in the period and was not reversed
      sql<{ side: 'BUY' | 'SELL'; unit: LedgerUnit; quantity: bigint; notional_irr: bigint; reference_mid_toman: bigint }>`
        SELECT o.side, i.unit, o.quantity, o.notional_irr, o.reference_mid_toman
          FROM orders o
          JOIN ledger_journals j ON j.id = o.journal_id
          JOIN instruments i ON i.code = o.instrument_code
         WHERE o.state = 'COMPLETED' AND j.created_at >= ${starts} AND j.created_at < ${ends}
           AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)`.execute(db),
      db
        .selectFrom('hedge_trades')
        .select(['side', 'unit', 'quantity', 'notional_irr', 'fee_irr', 'reference_mid_toman'])
        .where('state', '<>', 'CANCELLED')
        .where('created_at', '>=', starts)
        .where('created_at', '<', ends)
        .execute(),
      this.companyNet(db, 'fee_revenue', 'credit', starts, ends),
      sql<{ grp: ExpenseGroup; amount: bigint }>`
        SELECT COALESCE(x.category, CASE WHEN j.type = 'CORRECTING_JOURNAL' THEN 'BANK_CHARGES' ELSE 'ADJUSTMENT' END) AS grp,
               SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END)::bigint AS amount
          FROM ledger_entries e
          JOIN ledger_accounts a ON a.id = e.account_id
          JOIN ledger_journals j ON j.id = e.journal_id
          LEFT JOIN expenses x ON x.journal_id = e.journal_id
         WHERE a.owner_type = 'company' AND a.kind = 'expenses' AND a.unit = 'IRR'
           AND e.created_at >= ${starts} AND e.created_at < ${ends}
         GROUP BY 1`.execute(db),
      sql<{ mid_toman: bigint; published_at: Date }>`
        SELECT mid_toman, published_at FROM published_prices
         WHERE instrument_code = 'GOLD_750' AND published_at < ${ends}
         ORDER BY published_at DESC LIMIT 1`.execute(db),
      sql<{ mg: bigint }>`
        SELECT COALESCE(SUM(g.actual_qty), 0)::bigint AS mg
          FROM hedge_gold_legs g
          JOIN hedge_trades t ON t.id = g.hedge_trade_id
         WHERE t.side = 'BUY' AND g.unit = 'XAU750_MG' AND t.purpose_code IN ('BAND_REBALANCE', 'OTHER')
           AND g.state IN ('DELIVERED', 'DISCREPANCY', 'DISCREPANCY_SETTLED')
           AND g.delivered_at >= ${starts} AND g.delivered_at < ${ends}`.execute(db),
      this.companyGold(db, starts),
      this.companyGold(db, ends),
    ]);

    const byGroup = FINANCE_EXPENSE_GROUPS.map((group) => ({ group, amount: expenses.rows.find((r) => r.grp === group)?.amount ?? 0n }));
    const expensesIrr = expenses.rows.reduce((s, r) => s + r.amount, 0n);
    const goldMid = mid.rows[0] ?? null;
    const totals = financeTotals({
      orders: orders.rows.map((o): CompletedOrder => ({ side: o.side, unit: o.unit, quantity: o.quantity, notionalIrr: o.notional_irr, referenceMidToman: o.reference_mid_toman })),
      hedges: hedges.map((h): HedgeTrade => ({ side: h.side, unit: h.unit, quantity: h.quantity, notionalIrr: h.notional_irr, feeIrr: h.fee_irr, referenceMidToman: h.reference_mid_toman })),
      commissionIrr: commission,
      expensesIrr,
      goldMidToman: goldMid?.mid_toman ?? null,
    });

    return {
      period: { from, to, startsAt: starts.toISOString(), endsAt: ends.toISOString() },
      income: {
        spreadIrr: totals.spreadIrr.toString(),
        commissionIrr: commission.toString(),
        counterpartyImprovementIrr: totals.counterpartyImprovementIrr.toString(),
        ordersCounted: orders.rows.length,
        hedgesCounted: hedges.length,
        hedgesWithoutMid: totals.hedgesWithoutMid,
      },
      counterpartyFeesIrr: totals.counterpartyFeesIrr.toString(),
      expenses: { totalIrr: expensesIrr.toString(), byGroup: byGroup.map((g) => ({ group: g.group, amountIrr: g.amount.toString() })) },
      netBeforeTaxIrr: totals.netBeforeTaxIrr.toString(),
      goldEquivalent:
        goldMid && totals.goldEquivalentMg !== null
          ? { mg: totals.goldEquivalentMg.toString(), midToman: goldMid.mid_toman.toString(), publishedAt: goldMid.published_at.toISOString() }
          : null,
      goldAcquiredMg: (acquired.rows[0]?.mg ?? 0n).toString(),
      companyGoldMg: { start: goldStart.toString(), end: goldEnd.toString() },
    };
  }

  /** Latest journals, newest first (AdminFinance «آخرین اسناد»); names staff, never customers. */
  async journals(before: string | undefined, limit: number): Promise<JournalView[]> {
    const { rows } = await sql<{
      id: string;
      human_number: string;
      type: string;
      created_at: Date;
      actor_type: 'customer' | 'staff' | 'system';
      actor_name: string | null;
      causation_type: string | null;
      causation_id: string | null;
      debits: Array<{ unit: LedgerUnit; amount: string }> | null;
    }>`
      SELECT j.id, j.human_number::text AS human_number, j.type, j.created_at, j.actor_type,
             CASE WHEN j.actor_type = 'staff' THEN s.display_name END AS actor_name,
             j.causation_type, j.causation_id,
             (SELECT json_agg(json_build_object('unit', d.unit, 'amount', d.amount::text) ORDER BY d.unit)
                FROM (SELECT e.unit, SUM(e.amount) AS amount FROM ledger_entries e
                       WHERE e.journal_id = j.id AND e.side = 'debit' GROUP BY e.unit) d) AS debits
        FROM ledger_journals j
        LEFT JOIN staff_users s ON s.id = j.actor_id
       WHERE (${before ?? null}::bigint IS NULL OR j.human_number < ${before ?? null}::bigint)
       ORDER BY j.human_number DESC
       LIMIT ${limit}`.execute(this.db);
    return rows.map((r) => ({
      id: r.id,
      number: r.human_number,
      type: r.type,
      createdAt: r.created_at.toISOString(),
      actorType: r.actor_type,
      actorName: r.actor_name,
      causationType: r.causation_type,
      causationId: r.causation_id,
      debits: r.debits ?? [],
    }));
  }

  /** Net movement of a company IRR account in the period, signed by `side`. */
  private async companyNet(db: Db, kind: string, side: 'debit' | 'credit', starts: Date, ends: Date): Promise<bigint> {
    const { rows } = await sql<{ net: bigint }>`
      SELECT COALESCE(SUM(CASE WHEN e.side = ${side} THEN e.amount ELSE -e.amount END), 0)::bigint AS net
        FROM ledger_entries e
        JOIN ledger_accounts a ON a.id = e.account_id
       WHERE a.owner_type = 'company' AND a.kind = ${kind} AND a.unit = 'IRR'
         AND e.created_at >= ${starts} AND e.created_at < ${ends}`.execute(db);
    return rows[0]?.net ?? 0n;
  }

  /** Company-owned gold at a moment: vault gold less customer gold liabilities (P5-28 g). */
  private async companyGold(db: Db, at: Date): Promise<bigint> {
    const { rows } = await sql<{ mg: bigint }>`
      SELECT COALESCE(SUM(CASE
               WHEN a.owner_type = 'company' THEN CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END
               ELSE CASE WHEN e.side = 'credit' THEN -e.amount ELSE e.amount END
             END), 0)::bigint AS mg
        FROM ledger_entries e
        JOIN ledger_accounts a ON a.id = e.account_id
       WHERE e.unit = 'XAU750_MG' AND e.created_at < ${at}
         AND ((a.owner_type = 'company' AND a.kind = 'vault_gold') OR a.owner_type = 'customer')`.execute(db);
    return rows[0]?.mg ?? 0n;
  }
}
