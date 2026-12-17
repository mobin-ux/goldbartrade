import { Inject, Injectable } from '@nestjs/common';
import { FINANCE_EXPENSE_GROUPS, type FinanceView, type JournalView } from '@sharghi/contracts';
import { averageCostToman, valueAtMidRial } from '@sharghi/money';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { LedgerUnit } from '../../../../db/types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { toCsv } from '../domain/csv.js';
import { financeTotals, quoteUnitOf, type CompletedOrder, type HedgeTrade } from '../domain/finance.js';
import { replayWac, type MetalUnit, type WacEvent } from '../domain/wac.js';

type ExpenseGroup = (typeof FINANCE_EXPENSE_GROUPS)[number];


/**
 * Finance read model (P5-11, P5-28): income, expenses and gold figures of a period, read from the
 * ledger, completed orders and hedge trades. It never writes. A period is whole Tehran business
 * days; everything counts by the time its journal posted.
 */
@Injectable()
export class FinanceService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async bounds(from: string, to: string): Promise<{ starts: Date; ends: Date }> {
    const { rows } = await sql<{ starts: Date; ends: Date }>`
      SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts,
             (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends`.execute(this.db);
    return rows[0]!;
  }

  /** Completed orders whose completing journal posted in the period and was not reversed. */
  private async completedOrders(db: Db, starts: Date, ends: Date): Promise<CompletedOrder[]> {
    const { rows } = await sql<{ side: 'BUY' | 'SELL'; unit: LedgerUnit; quantity: bigint; notional_irr: bigint; reference_mid_toman: bigint }>`
      SELECT o.side, i.unit, o.quantity, o.notional_irr, o.reference_mid_toman
        FROM orders o
        JOIN ledger_journals j ON j.id = o.journal_id
        JOIN instruments i ON i.code = o.instrument_code
       WHERE o.state = 'COMPLETED' AND j.created_at >= ${starts} AND j.created_at < ${ends}
         AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)`.execute(db);
    return rows.map((o) => ({ side: o.side, unit: o.unit, quantity: o.quantity, notionalIrr: o.notional_irr, referenceMidToman: o.reference_mid_toman }));
  }

  /** Trading income of a period (P5-11): spread on completed orders and commission, as `finance()` counts them. */
  async income(from: string, to: string): Promise<{ spreadIrr: bigint; commissionIrr: bigint }> {
    const { starts, ends } = await this.bounds(from, to);
    const [orders, commissionIrr] = await Promise.all([this.completedOrders(this.db, starts, ends), this.companyNet(this.db, 'fee_revenue', 'credit', starts, ends)]);
    const { spreadIrr } = financeTotals({ orders, hedges: [], commissionIrr, expensesIrr: 0n, goldMidToman: null });
    return { spreadIrr, commissionIrr };
  }

  async finance(from: string, to: string): Promise<FinanceView> {
    const db = this.db;
    const { starts, ends } = await this.bounds(from, to);

    const [orders, hedges, commission, expenses, mid, acquired, goldStart, goldEnd, wac, deliveryFees] = await Promise.all([
      this.completedOrders(db, starts, ends),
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
      this.wac(db, starts, ends),
      this.companyNet(db, 'delivery_fee_revenue', 'credit', starts, ends),
    ]);

    const byGroup = FINANCE_EXPENSE_GROUPS.map((group) => ({ group, amount: expenses.rows.find((r) => r.grp === group)?.amount ?? 0n }));
    const expensesIrr = expenses.rows.reduce((s, r) => s + r.amount, 0n);
    const goldMid = mid.rows[0] ?? null;
    const totals = financeTotals({
      orders,
      hedges: hedges.map((h): HedgeTrade => ({ side: h.side, unit: h.unit, quantity: h.quantity, notionalIrr: h.notional_irr, feeIrr: h.fee_irr, referenceMidToman: h.reference_mid_toman })),
      commissionIrr: commission,
      deliveryFeesIrr: deliveryFees,
      expensesIrr,
      goldMidToman: goldMid?.mid_toman ?? null,
    });

    return {
      period: { from, to, startsAt: starts.toISOString(), endsAt: ends.toISOString() },
      income: {
        spreadIrr: totals.spreadIrr.toString(),
        commissionIrr: commission.toString(),
        deliveryFeesIrr: deliveryFees.toString(),
        counterpartyImprovementIrr: totals.counterpartyImprovementIrr.toString(),
        ordersCounted: orders.length,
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
      wac,
    };
  }

  /**
   * Accountant export (P5-15, P5-30): every ledger line posted in the period, as CSV in UTF-8 with a
   * BOM. Customer lines of one journal are summed per account kind and unit, so no customer is named
   * or identifiable. Each download is audited.
   */
  async exportCsv(from: string, to: string, staffId: string, meta: RequestMeta): Promise<string> {
    const { rows } = await sql<{
      human_number: string;
      posted_at: string;
      type: string;
      causation_type: string | null;
      causation_id: string | null;
      owner_type: string;
      kind: string;
      unit: LedgerUnit;
      debit: string;
      credit: string;
    }>`
      WITH bounds AS (
        SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts,
               (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends
      )
      SELECT j.human_number::text AS human_number,
             to_char(j.created_at AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS') AS posted_at,
             j.type, j.causation_type, j.causation_id, a.owner_type, a.kind, e.unit,
             SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE 0 END)::text AS debit,
             SUM(CASE WHEN e.side = 'credit' THEN e.amount ELSE 0 END)::text AS credit
        FROM ledger_journals j
        JOIN ledger_entries e ON e.journal_id = j.id
        JOIN ledger_accounts a ON a.id = e.account_id
        CROSS JOIN bounds b
       WHERE j.created_at >= b.starts AND j.created_at < b.ends
       GROUP BY j.human_number, j.created_at, j.type, j.causation_type, j.causation_id, a.owner_type, a.kind, e.unit
       ORDER BY j.human_number, a.owner_type, a.kind, e.unit`.execute(this.db);
    await this.audit.append({
      actorType: 'staff',
      actorId: staffId,
      action: 'finance.exported',
      entityType: 'finance_export',
      entityId: null,
      after: { from, to, lines: rows.length },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return toCsv(
      ['journal_number', 'posted_at_tehran', 'journal_type', 'causation_type', 'causation_id', 'account_owner', 'account_kind', 'unit', 'debit', 'credit'],
      rows.map((r) => [r.human_number, r.posted_at, r.type, r.causation_type ?? '', r.causation_id ?? '', r.owner_type, r.kind, r.unit, r.debit, r.credit]),
    );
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

  /**
   * WAC replay up to `ends` (P5-12, P5-29). Every journal posted before the period end that moves a
   * company trading position, owners' metal (`capital` in a metal unit) or `trading_result` becomes
   * replay events, in journal order. A reversed journal and its reversal are both left out.
   */
  private async wac(db: Db, starts: Date, ends: Date): Promise<FinanceView['wac']> {
    const [moves, mids] = await Promise.all([
      sql<{
        journal_id: string;
        human_number: bigint;
        created_at: Date;
        kind: string;
        unit: LedgerUnit;
        net_credit: bigint;
        mid_toman: bigint | null;
        result_unit: LedgerUnit | null;
      }>`
        WITH moves AS (
          SELECT j.id AS journal_id, j.human_number, j.created_at, j.causation_type, j.causation_id, a.kind, e.unit,
                 SUM(CASE WHEN e.side = 'credit' THEN e.amount ELSE -e.amount END)::bigint AS net_credit
            FROM ledger_journals j
            JOIN ledger_entries e ON e.journal_id = j.id
            JOIN ledger_accounts a ON a.id = e.account_id
           WHERE a.owner_type = 'company'
             AND (a.kind IN ('trading_position_xau', 'trading_position_emami', 'trading_position_irr', 'trading_result')
                  OR (a.kind = 'capital' AND a.unit <> 'IRR'))
             AND j.created_at < ${ends}
             AND j.reverses_journal_id IS NULL
             AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)
           GROUP BY j.id, j.human_number, j.created_at, j.causation_type, j.causation_id, a.kind, e.unit
        )
        SELECT m.journal_id, m.human_number, m.created_at, m.kind, m.unit, m.net_credit,
               CASE WHEN m.kind = 'capital' THEN (
                 SELECT p.mid_toman FROM published_prices p JOIN instruments i ON i.code = p.instrument_code
                  WHERE i.unit = m.unit AND p.published_at <= m.created_at
                  ORDER BY p.published_at DESC LIMIT 1) END AS mid_toman,
               CASE WHEN m.kind = 'trading_result' AND m.causation_type = 'hedge_trade' THEN (
                 SELECT t.unit FROM hedge_trades t WHERE t.id::text = m.causation_id) END AS result_unit
          FROM moves m
         WHERE m.net_credit <> 0
         ORDER BY m.human_number, m.kind, m.unit`.execute(db),
      sql<{ unit: LedgerUnit; mid_toman: bigint }>`
        SELECT DISTINCT ON (i.unit) i.unit, p.mid_toman
          FROM published_prices p JOIN instruments i ON i.code = p.instrument_code
         WHERE p.published_at < ${ends}
         ORDER BY i.unit, p.published_at DESC`.execute(db),
    ]);

    const UNITS: readonly MetalUnit[] = ['XAU750_MG', 'EMAMI_PC'];
    const isMetal = (u: LedgerUnit | null): u is MetalUnit => u === 'XAU750_MG' || u === 'EMAMI_PC';
    const events: WacEvent[] = [];
    const capitalWithoutMid: Record<MetalUnit, number> = { XAU750_MG: 0, EMAMI_PC: 0 };
    let unattributed = 0;

    // rows arrive grouped by journal (ordered by its number)
    const journals = new Map<string, typeof moves.rows>();
    for (const r of moves.rows) journals.set(r.journal_id, [...(journals.get(r.journal_id) ?? []), r]);
    for (const rows of journals.values()) {
      const { human_number: number, created_at: at } = rows[0]!;
      const traded = new Map<MetalUnit, bigint>();
      let irr = 0n;
      for (const r of rows) {
        if (r.kind === 'capital' && isMetal(r.unit)) {
          // credit to capital = owners' metal coming in, valued at the mid of that moment
          const quantity = r.net_credit;
          let valueIrr = 0n;
          if (quantity > 0n) {
            if (r.mid_toman === null) capitalWithoutMid[r.unit] += 1;
            else valueIrr = valueAtMidRial(quantity, r.mid_toman, quoteUnitOf(r.unit));
          }
          events.push({ number, at, unit: r.unit, kind: 'CAPITAL', quantity, valueIrr });
        } else if (r.kind === 'trading_position_irr') {
          irr -= r.net_credit; // a debit = Rial the company gave for metal
        } else if (r.kind === 'trading_result') {
          // an assay settlement (P4-9): Rial against the trade's metal, no quantity
          if (isMetal(r.result_unit)) events.push({ number, at, unit: r.result_unit, kind: 'TRADE', quantity: 0n, valueIrr: -r.net_credit });
          else unattributed += 1;
        } else if (isMetal(r.unit)) {
          traded.set(r.unit, (traded.get(r.unit) ?? 0n) + r.net_credit);
        }
      }
      const metals = [...traded.entries()].filter(([, q]) => q !== 0n);
      if (metals.length === 1) {
        const [unit, quantity] = metals[0]!;
        events.push({ number, at, unit, kind: irr === 0n ? 'WEIGHT' : 'TRADE', quantity, valueIrr: irr });
      } else {
        for (const [unit, quantity] of metals) events.push({ number, at, unit, kind: 'WEIGHT', quantity, valueIrr: 0n });
        if (irr !== 0n) unattributed += 1;
      }
    }

    const replay = replayWac(events, starts, ends);
    return {
      units: UNITS.map((unit) => {
        const r = replay[unit];
        const q = quoteUnitOf(unit);
        const midToman = mids.rows.find((m) => m.unit === unit)?.mid_toman ?? null;
        const markIrr = midToman === null ? null : valueAtMidRial(r.quantity, midToman, q);
        return {
          unit,
          quantity: r.quantity.toString(),
          basisIrr: r.basisIrr.toString(),
          averageCostToman: averageCostToman(r.basisIrr, r.quantity, q)?.toString() ?? null,
          realisedIrr: r.realisedIrr.toString(),
          realisedToDateIrr: r.realisedToDateIrr.toString(),
          markIrr: markIrr?.toString() ?? null,
          unrealisedIrr: markIrr === null ? null : (markIrr - r.basisIrr).toString(),
          midToman: midToman?.toString() ?? null,
          events: r.events,
          capitalWithoutMid: capitalWithoutMid[unit],
        };
      }),
      unattributedJournals: unattributed,
    };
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
