import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type StaffDepositGroup } from '@sharghi/contracts';
import { sql } from 'kysely';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { DepositState, JsonValue } from '../../../../db/types.js';
import { OBJECT_STORAGE_PORT, type ObjectStoragePort } from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { maskIban, maskMobile } from '../../common/identifiers.js';
import { iso } from '../../common/results.js';
import { sniffContentType } from '../../common/uploads.js';
import { depositView } from './deposit.service.js';

export const DEPOSIT_GROUPS: Record<StaffDepositGroup, readonly DepositState[]> = {
  pending: ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED'],
  approved: ['APPROVED'],
  rejected: ['REJECTED'],
};

/** "D-3F9A21": a short reference for people; the uuid stays the key. */
export const shortRef = (prefix: string, id: string): string => `${prefix}-${id.slice(-6).toUpperCase()}`;

const tehranToday = sql<Date>`(now() AT TIME ZONE 'Asia/Tehran')::date::timestamp AT TIME ZONE 'Asia/Tehran'`;

/** AdminDeposits read model: the queue with who, where to and what the bank statement says. */
@Injectable()
export class StaffDepositsView {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  async rows(filter: { group?: StaffDepositGroup | undefined; customerId?: string | undefined; id?: string | undefined }, db: Db = this.db): Promise<JsonValue[]> {
    let q = db
      .selectFrom('deposits as d')
      .innerJoin('bank_instruments as b', 'b.id', 'd.source_instrument_id')
      .innerJoin('customers as c', 'c.id', 'd.customer_id')
      .innerJoin('company_receiving_accounts as a', 'a.id', 'd.receiving_account_id')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'd.customer_id')
      .leftJoin('bank_statement_rows as s', 's.id', 'd.statement_row_id')
      .leftJoin('staff_users as f', 'f.id', 'd.first_approved_by')
      .leftJoin('staff_users as ap', 'ap.id', 'd.approved_by')
      .leftJoin('staff_users as lb', 'lb.id', 'd.bank_line_by')
      .leftJoin('staff_users as wb', 'wb.id', 'd.bank_waived_by')
      .selectAll('d')
      .select([
        'b.masked',
        'c.mobile_e164',
        'a.bank_name_fa',
        'a.iban as company_iban',
        'p.first_name',
        'p.last_name',
        'p.kyc_level',
        's.occurred_at as statement_at',
        's.amount_irr as statement_irr',
        's.tracking_number as statement_tracking',
        's.counterparty_masked as statement_payer',
        's.source as statement_source',
        's.confirmed_at as statement_confirmed_at',
        'lb.display_name as bank_line_name',
        'wb.display_name as bank_waived_name',
        // the same payment under another number? A hand-recorded line of this amount within an hour of
        // this one, or within a day when it is the same customer's. Many customers pay round amounts,
        // so the amount alone says nothing (P6-58).
        // A receipt approved without a bank record has no line, so its own stated time stands in (P6-66).
        sql<boolean>`d.state <> 'REJECTED' AND (EXISTS (
          SELECT 1 FROM bank_statement_rows m
           WHERE m.source = 'MANUAL' AND m.direction = 'CREDIT' AND m.confirmed_at IS NULL AND m.company_iban = a.iban
             AND m.amount_irr = d.amount_irr AND m.id IS DISTINCT FROM d.statement_row_id AND m.matched_deposit_id IS DISTINCT FROM d.id
             AND abs(extract(epoch FROM m.occurred_at - coalesce(s.occurred_at, d.paid_at))) <=
                 CASE WHEN EXISTS (SELECT 1 FROM deposits o WHERE o.id = m.matched_deposit_id AND o.customer_id = d.customer_id) THEN 86400 ELSE 3600 END)
          OR EXISTS (
          SELECT 1 FROM deposits w
           WHERE w.statement_check = 'WAIVED' AND w.state <> 'REJECTED' AND w.statement_row_id IS NULL AND w.id <> d.id
             AND w.receiving_account_id = d.receiving_account_id AND w.amount_irr = d.amount_irr
             AND abs(extract(epoch FROM w.paid_at - coalesce(s.occurred_at, d.paid_at))) <= CASE WHEN w.customer_id = d.customer_id THEN 86400 ELSE 3600 END))`.as('possible_duplicate'),
        'f.display_name as first_name_staff',
        'ap.display_name as approved_name_staff',
      ])
      .orderBy('d.created_at', 'desc')
      .limit(200);
    if (filter.group) q = q.where('d.state', 'in', [...DEPOSIT_GROUPS[filter.group]]);
    if (filter.customerId) q = q.where('d.customer_id', '=', filter.customerId);
    if (filter.id) q = q.where('d.id', '=', filter.id);
    const rows = await q.execute();
    return rows.map((r) => ({
      ...(depositView(r, r.masked) as Record<string, JsonValue>),
      statementCheck: r.statement_check,
      bankWaivedBy: r.bank_waived_by,
      bankWaivedByName: r.bank_waived_name,
      ref: shortRef('D', r.id),
      customerId: r.customer_id,
      customerName: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
      customerLevel: r.kyc_level ?? 'L0',
      customerMobileMasked: maskMobile(r.mobile_e164),
      firstApprovedBy: r.first_approved_by,
      firstApprovedByName: r.first_name_staff,
      approvedBy: r.approved_by,
      approvedByName: r.approved_name_staff,
      rejectNote: r.reject_note,
      receivingAccount: { bankNameFa: r.bank_name_fa, ibanMasked: maskIban(r.company_iban) },
      hasReceipt: r.receipt_object_key !== null,
      statementRow:
        r.statement_at && r.statement_irr !== null
          ? {
              occurredAt: iso(r.statement_at),
              amountIrr: r.statement_irr.toString(),
              trackingNumber: r.statement_tracking,
              payerMasked: r.statement_payer,
              source: r.statement_source,
              confirmedByFile: r.statement_source === 'MANUAL' && r.statement_confirmed_at !== null,
            }
          : null,
      bankLineBy: r.bank_line_by,
      bankLineByName: r.bank_line_name,
      possibleDuplicate: r.possible_duplicate,
    }));
  }

  async list(group: StaffDepositGroup): Promise<JsonValue> {
    const pending = [...DEPOSIT_GROUPS.pending];
    const [deposits, agg, reason, cap, accounts] = await Promise.all([
      this.rows({ group }),
      this.db
        .selectFrom('deposits')
        .select((eb) => [
          eb.fn.countAll<string>().filterWhere('state', 'in', pending).as('pending'),
          sql<string>`coalesce(sum(amount_irr) FILTER (WHERE state IN (${sql.join(pending)})), 0)`.as('pending_irr'),
          eb.fn.countAll<string>().filterWhere('state', '=', 'APPROVED').as('approved'),
          eb.fn.countAll<string>().filterWhere('state', '=', 'REJECTED').as('rejected'),
          sql<string>`count(*) FILTER (WHERE state = 'APPROVED' AND decided_at >= ${tehranToday})`.as('approved_today'),
          sql<string>`coalesce(sum(amount_irr) FILTER (WHERE state = 'APPROVED' AND decided_at >= ${tehranToday}), 0)`.as('approved_today_irr'),
          sql<string>`count(*) FILTER (WHERE state = 'REJECTED' AND decided_at >= ${tehranToday})`.as('rejected_today'),
          sql<string | null>`round(avg(extract(epoch FROM decided_at - created_at)) FILTER (WHERE state = 'APPROVED' AND decided_at >= ${tehranToday}))`.as('avg_review'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('deposits')
        .select(['reject_reason', (eb) => eb.fn.countAll<string>().as('n')])
        .where('state', '=', 'REJECTED')
        .where('reject_reason', 'is not', null)
        .where('decided_at', '>=', tehranToday)
        .groupBy('reject_reason')
        .orderBy('n', 'desc')
        .orderBy('reject_reason')
        .limit(1)
        .executeTakeFirst(),
      this.settings.getBigInt('payments.single_approver_cap_toman'),
      this.db.selectFrom('company_receiving_accounts').select(['id', 'bank_name_fa', 'iban']).where('active', '=', true).orderBy('created_at').execute(),
    ]);
    return {
      deposits,
      counts: { pending: Number(agg.pending), approved: Number(agg.approved), rejected: Number(agg.rejected) },
      kpis: {
        pendingCount: Number(agg.pending),
        pendingIrr: String(agg.pending_irr),
        approvedTodayCount: Number(agg.approved_today),
        approvedTodayIrr: String(agg.approved_today_irr),
        rejectedTodayCount: Number(agg.rejected_today),
        topRejectReasonToday: reason?.reject_reason ?? null,
        avgReviewSeconds: agg.avg_review === null ? null : Number(agg.avg_review),
      },
      singleApproverCapToman: cap.toString(),
      receivingAccounts: accounts.map((a) => ({ id: a.id, bankNameFa: a.bank_name_fa, ibanMasked: maskIban(a.iban) })),
    };
  }

  /** The customer's receipt image; each view is audited (it can show card and account numbers). */
  async receipt(depositId: string, staffId: string, meta: RequestMeta): Promise<{ bytes: Uint8Array; contentType: string }> {
    const d = await this.db.selectFrom('deposits').select(['id', 'receipt_object_key']).where('id', '=', depositId).executeTakeFirst();
    if (!d) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Deposit not found');
    if (d.receipt_object_key === null) throw new ApiException(404, ErrorCode.NOT_FOUND, 'This deposit has no receipt image');
    const bytes = await this.storage.getObject(d.receipt_object_key);
    const type = bytes ? sniffContentType(bytes) : null;
    if (!bytes || !type?.startsWith('image/')) throw new ApiException(404, ErrorCode.NOT_FOUND, 'The receipt image is missing');
    await this.audit.append({
      actorType: 'staff',
      actorId: staffId,
      action: 'deposit.receipt_viewed',
      entityType: 'deposit',
      entityId: d.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { bytes, contentType: type };
  }
}
