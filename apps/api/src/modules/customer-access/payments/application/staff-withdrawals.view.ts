import { Inject, Injectable } from '@nestjs/common';
import type { StaffWithdrawalGroup } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue, WithdrawalState } from '../../../../db/types.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { maskIban, maskMobile, normaliseDigits } from '../../common/identifiers.js';
import { iso } from '../../common/results.js';
import { requiresSecondApproval } from '../domain/deposit.state-machine.js';
import { parseNoTradeRule } from '../domain/withdrawal.state-machine.js';
import { shortRef } from './staff-deposits.view.js';
import { withdrawalView } from './withdrawal.service.js';

export const WITHDRAWAL_GROUPS: Record<StaffWithdrawalGroup, readonly WithdrawalState[]> = {
  pending: ['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL'],
  paid: ['PAID'],
  returned: ['RETURNED', 'CANCELLED'],
};

const tehranToday = sql<Date>`(now() AT TIME ZONE 'Asia/Tehran')::date::timestamp AT TIME ZONE 'Asia/Tehran'`;
const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** AdminWithdrawals read model: the payout list, its figures and the rules that apply. */
@Injectable()
export class StaffWithdrawalsView {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  async rows(filter: { group?: StaffWithdrawalGroup | undefined; customerId?: string | undefined; q?: string | undefined }): Promise<JsonValue[]> {
    let query = this.db
      .selectFrom('withdrawals as w')
      .innerJoin('bank_instruments as b', 'b.id', 'w.bank_instrument_id')
      .innerJoin('customers as c', 'c.id', 'w.customer_id')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'w.customer_id')
      .leftJoin('staff_users as f', 'f.id', 'w.first_approved_by')
      .leftJoin('staff_users as pb', 'pb.id', 'w.paid_by')
      .selectAll('w')
      .select(['b.masked', 'b.holder_name', 'b.bank_code as iban_bank', 'c.mobile_e164', 'p.first_name', 'p.last_name', 'f.display_name as first_name_staff', 'pb.display_name as paid_name_staff'])
      .orderBy('w.created_at', 'desc')
      .limit(200);
    if (filter.group) query = query.where('w.state', 'in', [...WITHDRAWAL_GROUPS[filter.group]]);
    if (filter.customerId) query = query.where('w.customer_id', '=', filter.customerId);
    if (filter.q) {
      const term = normaliseDigits(filter.q.trim());
      const ref = /^W-?([0-9A-Fa-f]{4,6})$/i.exec(term);
      if (ref) query = query.where(sql<boolean>`w.id::text LIKE ${`%${ref[1]!.toLowerCase()}`}`);
      else if (/^[0-9]{4,11}$/.test(term)) {
        // the end of the destination IBAN, or part of the mobile ("0912…" is stored as "+98912…")
        const digits = term.startsWith('0') ? term.slice(1) : term;
        query = query.where((eb) => eb.or([eb('b.masked', 'like', `%${escapeLike(term.slice(-4))}`), eb('c.mobile_e164', 'like', `%${escapeLike(digits)}%`)]));
      } else if (term.length >= 2) {
        query = query.where(sql<boolean>`concat_ws(' ', p.first_name, p.last_name) ILIKE ${`%${escapeLike(term)}%`}`);
      } else query = query.where(sql<boolean>`false`);
    }
    const [rows, cap, twoPerson] = await Promise.all([query.execute(), this.settings.getBigInt('payments.single_approver_cap_toman'), twoPersonRequired(this.db)]);
    return rows.map((r) => ({
      ...(withdrawalView(r, r.masked, r.iban_bank) as Record<string, JsonValue>),
      ref: shortRef('W', r.id),
      customerId: r.customer_id,
      customerName: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
      customerMobileMasked: maskMobile(r.mobile_e164),
      holderName: r.holder_name,
      holdUntil: iso(r.hold_until),
      firstApprovedBy: r.first_approved_by,
      firstApprovedByName: r.first_name_staff,
      paidByName: r.paid_name_staff,
      returnReason: r.return_reason,
      needsSecondApproval: twoPerson && requiresSecondApproval(r.amount_irr, cap),
    }));
  }

  async list(group: StaffWithdrawalGroup, q: string | undefined): Promise<JsonValue> {
    const pending = [...WITHDRAWAL_GROUPS.pending];
    const returned = [...WITHDRAWAL_GROUPS.returned];
    const [withdrawals, agg, reserved, account, bankBalance, cap, rule, holdHours] = await Promise.all([
      this.rows({ group, q }),
      this.db
        .selectFrom('withdrawals')
        .select([
          sql<string>`count(*) FILTER (WHERE state IN (${sql.join(pending)}))`.as('pending'),
          sql<string>`coalesce(sum(amount_irr) FILTER (WHERE state IN (${sql.join(pending)})), 0)`.as('pending_irr'),
          sql<string>`count(*) FILTER (WHERE state = 'ON_HOLD')`.as('on_hold'),
          sql<string>`count(*) FILTER (WHERE state = 'PAID')`.as('paid'),
          sql<string>`count(*) FILTER (WHERE state IN (${sql.join(returned)}))`.as('returned'),
          sql<string>`count(*) FILTER (WHERE state = 'PAID' AND decided_at >= ${tehranToday})`.as('paid_today'),
          sql<string>`coalesce(sum(amount_irr) FILTER (WHERE state = 'PAID' AND decided_at >= ${tehranToday}), 0)`.as('paid_today_irr'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('ledger_accounts as a')
        .innerJoin('ledger_account_balances as b', 'b.account_id', 'a.id')
        .select(sql<string>`coalesce(sum(b.balance), 0)::text`.as('total'))
        .where('a.owner_type', '=', 'customer')
        .where('a.kind', '=', 'reserved_withdrawal')
        .executeTakeFirstOrThrow(),
      this.db.selectFrom('company_receiving_accounts').select(['bank_name_fa', 'iban']).where('active', '=', true).orderBy('created_at').limit(1).executeTakeFirst(),
      this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR').then((id) => this.ledger.getBalance(id)),
      this.settings.getBigInt('payments.single_approver_cap_toman'),
      this.settings.getJson('payments.deposit_withdraw_no_trade_rule'),
      this.settings.getInt('payments.no_trade_hold_hours'),
    ]);
    return {
      withdrawals,
      counts: { pending: Number(agg.pending), paid: Number(agg.paid), returned: Number(agg.returned) },
      kpis: {
        pendingCount: Number(agg.pending),
        pendingIrr: String(agg.pending_irr),
        onHoldCount: Number(agg.on_hold),
        reservedIrr: reserved.total,
        paidTodayCount: Number(agg.paid_today),
        paidTodayIrr: String(agg.paid_today_irr),
      },
      payoutAccount: account ? { bankNameFa: account.bank_name_fa, ibanMasked: maskIban(account.iban), balanceIrr: bankBalance.toString() } : null,
      rules: { singleApproverCapToman: cap.toString(), noTradeRule: parseNoTradeRule(String(rule)), noTradeHoldHours: holdHours },
    };
  }
}
