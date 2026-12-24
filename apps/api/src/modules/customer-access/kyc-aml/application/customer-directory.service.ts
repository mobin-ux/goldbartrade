import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue } from '../../../../db/types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { maskMobile } from '../../common/identifiers.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { iso, okResult, refusal } from '../../common/results.js';
import { DepositService } from '../../payments/application/deposit.service.js';
import { WithdrawalService } from '../../payments/application/withdrawal.service.js';
import { WalletAdjustmentService } from '../../wallet/wallet-adjustment.service.js';
import { WalletService } from '../../wallet/wallet.service.js';
import { BankInstrumentService } from './bank-instrument.service.js';
import { CustomerWatchService } from './customer-watch.service.js';
import { KycService } from './kyc.service.js';

/** Start of today in Tehran: the same window the order and withdrawal daily limits use. */
const tehranDayStart = sql<Date>`date_trunc('day', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran'`;
const FEED = 6;

/** The device family of a session, from its user agent. The agent itself never leaves the server. */
export function deviceOf(userAgent: string | null): 'android' | 'ios' | 'web' | null {
  if (!userAgent) return null;
  if (/android/i.test(userAgent)) return 'android';
  if (/iphone|ipad|ios/i.test(userAgent)) return 'ios';
  return 'web';
}

/** Staff read model of customers. Identifiers are masked; unmasking is not offered here. */
@Injectable()
export class CustomerDirectoryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(DepositService) private readonly deposits: DepositService,
    @Inject(WithdrawalService) private readonly withdrawals: WithdrawalService,
    @Inject(BankInstrumentService) private readonly banks: BankInstrumentService,
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(CustomerWatchService) private readonly watch: CustomerWatchService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WalletAdjustmentService) private readonly adjustments: WalletAdjustmentService,
  ) {}

  async detail(customerId: string): Promise<JsonValue | null> {
    const c = await this.db
      .selectFrom('customers')
      .select(['id', 'mobile_e164', 'created_at'])
      .where('id', '=', customerId)
      .executeTakeFirst();
    if (!c) return null;
    const [profile, wallet, deposits, withdrawals, instruments, kyc, watch, transactions, used, security, activity, notes, orders, adjustments] = await Promise.all([
      this.kyc.profile({ id: c.id, mobileE164: c.mobile_e164 }, maskMobile),
      this.wallet.getWallet(c.id),
      this.deposits.staffList({ customerId: c.id }),
      this.withdrawals.staffList({ customerId: c.id }),
      this.banks.list(c.id),
      this.kyc.status(c.id),
      this.watch.get(c.id),
      this.wallet.listTransactions(c.id, 20),
      this.usedToday(c.id),
      this.security(c.id),
      this.activity(c.id),
      this.notes(c.id),
      this.db.selectFrom('orders').select(sql<string>`count(*)`.as('n')).where('customer_id', '=', c.id).executeTakeFirstOrThrow(),
      this.adjustments.listForStaff(c.id),
    ]);
    return {
      profile,
      wallet: WalletService.view(wallet),
      deposits,
      withdrawals,
      instruments,
      kyc,
      memberSince: c.created_at.toISOString(),
      watched: watch !== null,
      transactions,
      adjustments,
      limitsUsedToday: used,
      security,
      activity,
      notes,
      orderCount: Number(orders.n),
    };
  }

  /** Today's use of the daily limits, counted as `OrderService` and `WithdrawalService` count them. */
  private async usedToday(customerId: string): Promise<JsonValue> {
    const [buy, sell, withdrawal] = await Promise.all([
      this.db
        .selectFrom('orders')
        .select(sql<string>`COALESCE(SUM(total_irr), 0)::text`.as('total'))
        .where('customer_id', '=', customerId)
        .where('side', '=', 'BUY')
        .where('state', 'not in', ['REJECTED', 'EXPIRED', 'FAILED'])
        .where('created_at', '>=', tehranDayStart)
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('orders')
        .select(sql<string>`COALESCE(SUM(total_irr), 0)::text`.as('total'))
        .where('customer_id', '=', customerId)
        .where('side', '=', 'SELL')
        .where('state', 'not in', ['REJECTED', 'EXPIRED', 'FAILED'])
        .where('created_at', '>=', tehranDayStart)
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('withdrawals')
        .select(sql<string>`COALESCE(SUM(amount_irr), 0)::text`.as('total'))
        .where('customer_id', '=', customerId)
        .where('state', 'not in', ['CANCELLED', 'RETURNED'])
        .where('created_at', '>=', tehranDayStart)
        .executeTakeFirstOrThrow(),
    ]);
    return { buyIrr: buy.total, sellIrr: sell.total, withdrawalIrr: withdrawal.total };
  }

  private async security(customerId: string): Promise<JsonValue> {
    const [last, active, passcode] = await Promise.all([
      this.db
        .selectFrom('sessions')
        .select(['created_at', 'user_agent'])
        .where('actor_type', '=', 'customer')
        .where('actor_id', '=', customerId)
        .where('rotated_from', 'is', null)
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
      this.db
        .selectFrom('sessions')
        .select(sql<string>`count(*)`.as('n'))
        .where('actor_type', '=', 'customer')
        .where('actor_id', '=', customerId)
        .where('revoked_at', 'is', null)
        .where('expires_at', '>', sql<Date>`now()`)
        .executeTakeFirstOrThrow(),
      this.db.selectFrom('customer_passcodes').select('customer_id').where('customer_id', '=', customerId).executeTakeFirst(),
    ]);
    return {
      lastLoginAt: iso(last?.created_at ?? null),
      lastLoginDevice: deviceOf(last?.user_agent ?? null),
      activeSessions: Number(active.n),
      /** AdminCustomer's "رمز ورود اپ" (UI-49). */
      passcodeEnabled: passcode !== undefined,
    };
  }

  /** The newest few things the customer did: orders, deposits, withdrawals, sign-ins and KYC requests. */
  private async activity(customerId: string): Promise<JsonValue[]> {
    const [orders, deposits, withdrawals, logins, kyc] = await Promise.all([
      this.db
        .selectFrom('orders')
        .select(['id', 'human_code', 'side', 'instrument_code', 'quantity', 'state', 'auto_approved', 'created_at'])
        .where('customer_id', '=', customerId)
        .orderBy('created_at', 'desc')
        .limit(FEED)
        .execute(),
      this.db.selectFrom('deposits').select(['id', 'amount_irr', 'state', 'created_at']).where('customer_id', '=', customerId).orderBy('created_at', 'desc').limit(FEED).execute(),
      this.db.selectFrom('withdrawals').select(['id', 'amount_irr', 'state', 'created_at']).where('customer_id', '=', customerId).orderBy('created_at', 'desc').limit(FEED).execute(),
      this.db
        .selectFrom('sessions')
        .select(['id', 'user_agent', 'created_at'])
        .where('actor_type', '=', 'customer')
        .where('actor_id', '=', customerId)
        .where('rotated_from', 'is', null)
        .orderBy('created_at', 'desc')
        .limit(FEED)
        .execute(),
      this.db.selectFrom('kyc_requests').select(['id', 'level', 'state', 'created_at']).where('customer_id', '=', customerId).orderBy('created_at', 'desc').limit(FEED).execute(),
    ]);
    const items: Array<{ at: Date; item: Record<string, JsonValue> }> = [
      ...orders.map((o) => ({
        at: o.created_at,
        item: {
          kind: 'order',
          id: o.id,
          humanCode: o.human_code,
          side: o.side,
          instrument: o.instrument_code,
          quantity: o.quantity.toString(),
          state: o.state,
          autoApproved: o.auto_approved,
        },
      })),
      ...deposits.map((d) => ({ at: d.created_at, item: { kind: 'deposit', id: d.id, amountIrr: d.amount_irr.toString(), state: d.state } })),
      ...withdrawals.map((w) => ({ at: w.created_at, item: { kind: 'withdrawal', id: w.id, amountIrr: w.amount_irr.toString(), state: w.state } })),
      ...logins.map((s) => ({ at: s.created_at, item: { kind: 'login', id: s.id, device: deviceOf(s.user_agent) } })),
      ...kyc.map((k) => ({ at: k.created_at, item: { kind: 'kyc', id: k.id, level: k.level, state: k.state } })),
    ];
    return items
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, FEED)
      .map(({ at, item }) => ({ ...item, at: at.toISOString() }));
  }

  private async notes(customerId: string): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('customer_notes as n')
      .innerJoin('staff_users as s', 's.id', 'n.author_id')
      .select(['n.id', 'n.text', 'n.created_at', 's.display_name'])
      .where('n.customer_id', '=', customerId)
      .orderBy('n.created_at', 'desc')
      .orderBy('n.id', 'desc')
      .limit(100)
      .execute();
    return rows.map((r) => ({ id: r.id, text: r.text, authorName: r.display_name, createdAt: r.created_at.toISOString() }));
  }

  /** An internal note on the customer's file (append-only; customers never see notes). */
  async addNote(trx: Db, input: { customerId: string; staffId: string; text: string }, meta: RequestMeta): Promise<HandlerResult> {
    const customer = await trx.selectFrom('customers').select('id').where('id', '=', input.customerId).executeTakeFirst();
    if (!customer) return refusal(404, ErrorCode.NOT_FOUND, 'Customer not found');
    const note = await trx
      .insertInto('customer_notes')
      .values({ customer_id: input.customerId, author_id: input.staffId, text: input.text })
      .returning(['id', 'created_at'])
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: input.staffId,
        action: 'customer.note',
        entityType: 'customer',
        entityId: input.customerId,
        after: { noteId: note.id, length: input.text.length },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(201, { note: { id: note.id, createdAt: note.created_at.toISOString() } });
  }
}
