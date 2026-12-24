import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type WithdrawOtpRequest, type WithdrawRequest } from '@sharghi/contracts';
import { tomanToRial } from '@sharghi/money';
import { sql, type Selectable, type UpdateObject } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { Database, JsonValue, WithdrawalState, WithdrawalsTable } from '../../../../db/types.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { SMS_PORT, type SmsPort } from '../../../platform/adapters/ports.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canonicalJson, type HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { generateOtpCode, hashOtp, otpMatches } from '../../../platform/identity-access/domain/otp.js';
import { IDENTITY_SECRETS, type IdentitySecrets } from '../../../platform/identity-access/infra/secrets.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { bankReferenceTaken } from '../../../platform/bank-references/bank-references.js';
import { PiiCipher } from '../../common/pii-cipher.js';
import {
  concurrentModification,
  iso,
  isUniqueViolation,
  mapDomainErrors,
  okResult,
  refusal,
  tomanString,
} from '../../common/results.js';
import { dailyWithdrawalCapToman } from '../../kyc-aml/domain/kyc.state-machine.js';
import { KycService } from '../../kyc-aml/application/kyc.service.js';
import { requiresSecondApproval } from '../domain/deposit.state-machine.js';
import {
  customerMayCancel,
  decideNoTrade,
  parseNoTradeRule,
  withdrawalMachine,
  type WithdrawalEvent,
} from '../domain/withdrawal.state-machine.js';

type WithdrawalRow = Selectable<WithdrawalsTable>;
type WithdrawalPatch = UpdateObject<Database, 'withdrawals'>;

export interface StaffActor {
  id: string;
  permissions: ReadonlySet<string>;
}

type Actor = { type: 'customer'; id: string } | { type: 'staff'; id: string } | { type: 'system' };

export function withdrawalView(w: WithdrawalRow, ibanMasked: string | null, ibanBankCode: string | null = null): JsonValue {
  return {
    id: w.id,
    amountIrr: w.amount_irr.toString(),
    amountToman: tomanString(w.amount_irr),
    state: w.state,
    ibanMasked,
    ibanBankCode,
    holdReason: w.hold_reason,
    paidTrackingNumber: w.paid_tracking_number,
    payoutBatchId: w.payout_batch_id,
    createdAt: w.created_at.toISOString(),
    decidedAt: iso(w.decided_at),
  };
}

/** Binds a step-up code to the exact operation it confirms. */
function stepUpContext(customerId: string, body: { amountToman: string; ibanId: string }): string {
  return createHash('sha256')
    .update(canonicalJson({ customerId, amountToman: body.amountToman, ibanId: body.ibanId }))
    .digest('hex');
}

/**
 * Withdrawals (brief §10): verified own IBAN only, SMS step-up per request, the amount moves to
 * `reserved_withdrawal` on submission, and payment is closed with the bank tracking code.
 */
@Injectable()
export class WithdrawalService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
  ) {}

  // -------------------------------------------------------------------------
  // Customer: step-up code, request, cancel
  // -------------------------------------------------------------------------
  async requestStepUp(
    trx: Db,
    customer: { id: string; mobileE164: string; status: string },
    body: WithdrawOtpRequest,
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    const pre = await this.precheck(trx, customer, body);
    if (pre) return pre;
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`stepup:${customer.id}`}, 0))`.execute(trx);
    const [ttl, cooldown] = await Promise.all([
      this.settings.getInt('security.otp_ttl_seconds', trx),
      this.settings.getInt('security.otp_resend_cooldown_seconds', trx),
    ]);
    const recent = await trx
      .selectFrom('customer_step_up_challenges')
      .select('id')
      .where('customer_id', '=', customer.id)
      .where('created_at', '>', sql<Date>`now() - ${cooldown} * interval '1 second'`)
      .executeTakeFirst();
    if (recent) {
      return refusal(429, ErrorCode.RATE_LIMITED, 'Please wait before requesting another code');
    }
    await trx
      .updateTable('customer_step_up_challenges')
      .set({ consumed_at: sql<Date>`now()` })
      .where('customer_id', '=', customer.id)
      .where('consumed_at', 'is', null)
      .execute();
    const code = generateOtpCode();
    const challenge = await trx
      .insertInto('customer_step_up_challenges')
      .values({
        customer_id: customer.id,
        purpose: 'WITHDRAWAL',
        context_hash: stepUpContext(customer.id, body),
        code_hash: hashOtp(this.secrets.otpKey, `withdrawal:${customer.id}`, code),
        expires_at: sql<Date>`now() + ${ttl} * interval '1 second'`,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'customer', actorId: customer.id, action: 'withdrawal.step_up_requested', entityType: 'step_up_challenge', entityId: challenge.id, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return okResult(200, { challengeId: challenge.id, expiresInSeconds: ttl, resendAfterSeconds: cooldown }, async () => {
      await this.sms.sendOtp(customer.mobileE164, code);
    });
  }

  /** Business checks that need no writes (run before the step-up code and again on submit). */
  private async precheck(
    trx: Db,
    customer: { id: string; status: string },
    body: { amountToman: string; ibanId: string },
  ): Promise<HandlerResult | null> {
    if (customer.status !== 'ACTIVE') {
      return refusal(403, ErrorCode.CUSTOMER_RESTRICTED, 'Account is restricted');
    }
    const amountToman = BigInt(body.amountToman);
    const minToman = await this.settings.getBigInt('payments.withdraw_min_toman', trx);
    if (amountToman < minToman) {
      return refusal(422, ErrorCode.AMOUNT_BELOW_MINIMUM, `Minimum withdrawal is ${minToman} Toman`);
    }
    const iban = await trx
      .selectFrom('bank_instruments')
      .select('id')
      .where('id', '=', body.ibanId)
      .where('customer_id', '=', customer.id)
      .where('kind', '=', 'IBAN')
      .where('status', '=', 'VERIFIED')
      .executeTakeFirst();
    if (!iban) {
      return refusal(422, ErrorCode.BANK_INSTRUMENT_NOT_VERIFIED, 'Withdrawals go only to a verified IBAN in your own name');
    }
    const [level, tiers] = await Promise.all([this.kyc.getLevel(customer.id, trx), this.kyc.getTiers(trx)]);
    const capToman = dailyWithdrawalCapToman(tiers, level);
    if (capToman === null) {
      return refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Your verification level does not allow withdrawals');
    }
    const today = await trx
      .selectFrom('withdrawals')
      .select(sql<string>`COALESCE(SUM(amount_irr), 0)::text`.as('total'))
      .where('customer_id', '=', customer.id)
      .where('state', 'not in', ['CANCELLED', 'RETURNED'])
      .where('created_at', '>=', sql<Date>`date_trunc('day', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran'`)
      .executeTakeFirstOrThrow();
    const amountIrr = tomanToRial(amountToman);
    if (BigInt(today.total) + amountIrr > tomanToRial(capToman)) {
      return refusal(422, ErrorCode.LIMIT_EXCEEDED, 'Daily withdrawal limit exceeded');
    }
    const availableId = await this.ledger.getCustomerAccountId(customer.id, 'available', 'IRR', trx);
    if ((await this.ledger.getBalance(availableId, trx)) < amountIrr) {
      return refusal(422, ErrorCode.INSUFFICIENT_FUNDS, 'Insufficient available balance');
    }
    return null;
  }

  async request(
    trx: Db,
    customer: { id: string; status: string },
    body: WithdrawRequest,
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    const pre = await this.precheck(trx, customer, body);
    if (pre) return pre;

    // Step-up verification. Refusals are returned (not thrown) so the attempt counter commits.
    const maxAttempts = await this.settings.getInt('security.otp_max_attempts', trx);
    const challenge = await trx
      .selectFrom('customer_step_up_challenges')
      .select(['id', 'code_hash', 'context_hash', 'attempts', sql<boolean>`expires_at <= now()`.as('expired')])
      .where('id', '=', body.challengeId)
      .where('customer_id', '=', customer.id)
      .where('purpose', '=', 'WITHDRAWAL')
      .where('consumed_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    const deny = async (status: number, code: ErrorCode, reason: string): Promise<HandlerResult> => {
      await this.audit.append(
        { actorType: 'customer', actorId: customer.id, action: 'withdrawal.step_up_failed', entityType: 'step_up_challenge', entityId: body.challengeId, after: { reason }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return refusal(status, code, 'Confirmation code refused');
    };
    if (!challenge) return deny(401, ErrorCode.OTP_INVALID, 'no_challenge');
    if (challenge.expired) return deny(401, ErrorCode.OTP_EXPIRED, 'expired');
    if (challenge.attempts >= maxAttempts) return deny(429, ErrorCode.OTP_ATTEMPTS_EXCEEDED, 'attempts_exceeded');
    const contextOk = challenge.context_hash === stepUpContext(customer.id, body);
    if (!contextOk || !otpMatches(this.secrets.otpKey, `withdrawal:${customer.id}`, body.code, challenge.code_hash)) {
      await trx
        .updateTable('customer_step_up_challenges')
        .set({ attempts: challenge.attempts + 1 })
        .where('id', '=', challenge.id)
        .execute();
      return deny(401, ErrorCode.OTP_INVALID, contextOk ? 'mismatch' : 'context_mismatch');
    }
    await trx
      .updateTable('customer_step_up_challenges')
      .set({ consumed_at: sql<Date>`now()` })
      .where('id', '=', challenge.id)
      .execute();

    return mapDomainErrors(async () => {
      const id = uuidv7();
      const amountIrr = tomanToRial(BigInt(body.amountToman));
      const hold = await this.ledger.transferHold(
        {
          idempotencyKey: uuidv7(),
          customerId: customer.id,
          unit: 'IRR',
          amount: amountIrr,
          reason: 'withdrawal',
          direction: 'hold',
          causation: { type: 'withdrawal', id },
          actor: { type: 'customer', id: customer.id },
        },
        trx,
      );
      let w = await trx
        .insertInto('withdrawals')
        .values({
          id,
          customer_id: customer.id,
          amount_irr: amountIrr,
          bank_instrument_id: body.ibanId,
          state: 'REQUESTED',
          hold_journal_id: hold.journalId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.append(
        { actorType: 'customer', actorId: customer.id, action: 'withdrawal.requested', entityType: 'withdrawal', entityId: id, after: { state: 'REQUESTED', amountIrr: amountIrr.toString() }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );

      const [ruleValue, holdHours, untraded] = await Promise.all([
        this.settings.getJson<string>('payments.deposit_withdraw_no_trade_rule', trx),
        this.settings.getInt('payments.no_trade_hold_hours', trx),
        this.depositedWithoutTrading(trx, customer.id),
      ]);
      const decision = decideNoTrade(parseNoTradeRule(String(ruleValue)), untraded, holdHours);
      w =
        decision.event === 'clear'
          ? await this.transition(trx, w, 'clear', {}, { type: 'system' })
          : await this.transition(
              trx,
              w,
              'hold',
              {
                hold_reason: decision.holdReason,
                ...(decision.holdReason === 'NO_TRADE_TIMED_HOLD'
                  ? { hold_until: sql<Date>`now() + ${decision.holdHours} * interval '1 hour'` }
                  : {}),
              },
              { type: 'system' },
            );
      await this.outbox.enqueue(
        { type: 'withdrawal.requested', aggregateType: 'withdrawal', aggregateId: id, payload: { customerId: customer.id, withdrawalId: id, amountIrr: amountIrr.toString(), state: w.state } },
        trx,
      );
      const iban = await trx
        .selectFrom('bank_instruments')
        .select(['masked', 'bank_code'])
        .where('id', '=', body.ibanId)
        .executeTakeFirstOrThrow();
      return okResult(201, { withdrawal: withdrawalView(w, iban.masked, iban.bank_code) });
    });
  }

  /**
   * True when an approved deposit has not been followed by any trade (journal caused by an order)
   * on the customer's accounts. Orders arrive in Phase 3; until then every deposit is "untraded".
   */
  private async depositedWithoutTrading(trx: Db, customerId: string): Promise<boolean> {
    const { rows } = await sql<{ untraded: boolean }>`
      SELECT EXISTS (
        SELECT 1 FROM deposits d
         WHERE d.customer_id = ${customerId}
           AND d.state = 'APPROVED'
           AND d.decided_at > COALESCE((
             SELECT max(j.created_at)
               FROM ledger_journals j
               JOIN ledger_entries e ON e.journal_id = j.id
               JOIN ledger_accounts a ON a.id = e.account_id
              WHERE j.causation_type = 'order' AND a.owner_type = 'customer' AND a.owner_id = ${customerId}
           ), '-infinity'::timestamptz)
      ) AS untraded`.execute(trx);
    return rows[0]?.untraded === true;
  }

  async cancel(trx: Db, customerId: string, withdrawalId: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const w = await this.lock(trx, withdrawalId, customerId);
      if (!w) return refusal(404, ErrorCode.NOT_FOUND, 'Withdrawal not found');
      if (!customerMayCancel(w.state, w.payout_batch_id)) {
        return refusal(409, ErrorCode.ILLEGAL_STATE, 'This withdrawal can no longer be cancelled');
      }
      const released = await this.release(trx, w, 'cancel', { type: 'customer', id: customerId }, {}, meta);
      return okResult(200, { withdrawal: withdrawalView(released, null) });
    });
  }

  // -------------------------------------------------------------------------
  // Staff: release hold, first approval, pay, return, payout batches
  // -------------------------------------------------------------------------
  async staffRelease(trx: Db, staff: StaffActor, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const w = await this.lock(trx, id);
      if (!w) return refusal(404, ErrorCode.NOT_FOUND, 'Withdrawal not found');
      if (!withdrawalMachine.can(w.state, 'release')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Withdrawal is ${w.state}`);
      const next = await this.transition(trx, w, 'release', {}, { type: 'staff', id: staff.id }, meta);
      return okResult(200, { withdrawal: withdrawalView(next, null) });
    });
  }

  async staffApprove(trx: Db, staff: StaffActor, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const w = await this.lock(trx, id);
      if (!w) return refusal(404, ErrorCode.NOT_FOUND, 'Withdrawal not found');
      if (w.state !== 'READY') return refusal(409, ErrorCode.ILLEGAL_STATE, `Withdrawal is ${w.state}`);
      const cap = await this.settings.getBigInt('payments.single_approver_cap_toman', trx);
      if (!requiresSecondApproval(w.amount_irr, cap)) {
        return refusal(409, ErrorCode.ILLEGAL_STATE, 'At or under the single-approver cap: pay directly');
      }
      const next = await this.transition(trx, w, 'firstApprove', { first_approved_by: staff.id }, { type: 'staff', id: staff.id }, meta);
      return okResult(200, { withdrawal: withdrawalView(next, null) });
    });
  }

  async staffMarkPaid(trx: Db, staff: StaffActor, id: string, trackingNumber: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const w = await this.lock(trx, id);
      if (!w) return refusal(404, ErrorCode.NOT_FOUND, 'Withdrawal not found');
      if (w.state !== 'READY' && w.state !== 'SECOND_APPROVAL') {
        return refusal(409, ErrorCode.ILLEGAL_STATE, `Withdrawal is ${w.state}`);
      }
      if (w.state === 'READY') {
        const cap = await this.settings.getBigInt('payments.single_approver_cap_toman', trx);
        // with the two-person rule off, a payer who may approve pays in one step (P1-15)
        if (requiresSecondApproval(w.amount_irr, cap) && (!staff.permissions.has('second_approval_money_price') || (await twoPersonRequired(trx)))) {
          return refusal(422, ErrorCode.CHECKS_NOT_PASSED, 'Above the single-approver cap: a first approval is required');
        }
      } else {
        if (w.first_approved_by === staff.id && (await twoPersonRequired(trx))) {
          return refusal(403, ErrorCode.MAKER_CHECKER_VIOLATION, 'The payer must differ from the first approver');
        }
        if (!staff.permissions.has('second_approval_money_price')) {
          return refusal(403, ErrorCode.FORBIDDEN, 'Second approval permission required');
        }
      }
      const account = await trx
        .selectFrom('company_receiving_accounts')
        .select('bank_code')
        .where('active', '=', true)
        .orderBy('created_at')
        .limit(1)
        .executeTakeFirstOrThrow();
      // P5-19: unique across every company bank movement at this bank, not only payouts.
      if (await bankReferenceTaken(trx, account.bank_code, trackingNumber)) {
        return refusal(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This payout tracking number is already used');
      }
      const [reservedId, bankId] = await Promise.all([
        this.ledger.getCustomerAccountId(w.customer_id, 'reserved_withdrawal', 'IRR', trx),
        this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR', trx),
      ]);
      // P5-1: after net customer selling the money owed may still sit in the operating account.
      // Refuse cleanly (the withdrawal keeps its state) until finance records a top-up transfer.
      const bankBalance = await this.ledger.lockBalance(bankId, trx);
      if (bankBalance < w.amount_irr) {
        return refusal(
          409,
          ErrorCode.SEGREGATION_TOPUP_REQUIRED,
          `The customer-funds account is ${(w.amount_irr - bankBalance).toString()} IRR short for this payout; record a top-up transfer first`,
        );
      }
      const journal = await this.ledger.postJournal(
        {
          idempotencyKey: uuidv7(),
          type: 'WITHDRAWAL_PAID',
          causation: { type: 'withdrawal', id: w.id },
          actor: { type: 'staff', id: staff.id },
          lines: [
            { accountId: reservedId, unit: 'IRR', side: 'debit', amount: w.amount_irr },
            { accountId: bankId, unit: 'IRR', side: 'credit', amount: w.amount_irr },
          ],
        },
        trx,
      );
      let paid: WithdrawalRow;
      try {
        paid = await this.transition(
          trx,
          w,
          'pay',
          {
            paid_bank_code: account.bank_code,
            paid_tracking_number: trackingNumber,
            paid_by: staff.id,
            settle_journal_id: journal.journalId,
            decided_at: sql<Date>`now()`,
          },
          { type: 'staff', id: staff.id },
          meta,
        );
      } catch (err) {
        if (isUniqueViolation(err, 'withdrawals_paid_tracking_uq')) {
          throw new ApiException(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This payout tracking number is already used');
        }
        throw err;
      }
      await this.outbox.enqueue(
        { type: 'withdrawal.paid', aggregateType: 'withdrawal', aggregateId: w.id, payload: { customerId: w.customer_id, withdrawalId: w.id, amountIrr: w.amount_irr.toString() } },
        trx,
      );
      return okResult(200, { withdrawal: withdrawalView(paid, null), journalId: journal.journalId });
    });
  }

  async staffReturn(trx: Db, staff: StaffActor, id: string, reason: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const w = await this.lock(trx, id);
      if (!w) return refusal(404, ErrorCode.NOT_FOUND, 'Withdrawal not found');
      if (!withdrawalMachine.can(w.state, 'return')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Withdrawal is ${w.state}`);
      const returned = await this.release(trx, w, 'return', { type: 'staff', id: staff.id }, { return_reason: reason }, meta);
      return okResult(200, { withdrawal: withdrawalView(returned, null) });
    });
  }

  /** RETURNED / CANCELLED: release the hold back to available in the same transaction. */
  private async release(
    trx: Db,
    w: WithdrawalRow,
    event: 'cancel' | 'return',
    actor: Actor & { id: string },
    patch: WithdrawalPatch,
    meta: RequestMeta,
  ): Promise<WithdrawalRow> {
    const journal = await this.ledger.transferHold(
      {
        idempotencyKey: uuidv7(),
        customerId: w.customer_id,
        unit: 'IRR',
        amount: w.amount_irr,
        reason: 'withdrawal',
        direction: 'release',
        causation: { type: 'withdrawal', id: w.id },
        actor,
      },
      trx,
    );
    const next = await this.transition(
      trx,
      w,
      event,
      { ...patch, settle_journal_id: journal.journalId, decided_at: sql<Date>`now()` },
      actor,
      meta,
    );
    await this.outbox.enqueue(
      { type: event === 'cancel' ? 'withdrawal.cancelled' : 'withdrawal.returned', aggregateType: 'withdrawal', aggregateId: w.id, payload: { customerId: w.customer_id, withdrawalId: w.id, amountIrr: w.amount_irr.toString() } },
      trx,
    );
    return next;
  }

  async createPayoutBatch(trx: Db, staff: StaffActor, ids: readonly string[], meta: RequestMeta): Promise<HandlerResult> {
    const unique = [...new Set(ids)].sort();
    const rows = await trx
      .selectFrom('withdrawals')
      .selectAll()
      .where('id', 'in', unique)
      .orderBy('id')
      .forUpdate()
      .execute();
    const eligible = rows.filter((r) => (r.state === 'READY' || r.state === 'SECOND_APPROVAL') && r.payout_batch_id === null);
    if (eligible.length !== unique.length) {
      return refusal(409, ErrorCode.ILLEGAL_STATE, 'Every withdrawal must be READY or SECOND_APPROVAL and not already batched');
    }
    const file = await this.renderPayoutFile(trx, eligible);
    const total = eligible.reduce((s, r) => s + r.amount_irr, 0n);
    const batch = await trx
      .insertInto('payout_batches')
      .values({
        created_by: staff.id,
        item_count: eligible.length,
        total_irr: total,
        file_sha256: createHash('sha256').update(file).digest('hex'),
      })
      .returning(['id', 'created_at'])
      .executeTakeFirstOrThrow();
    for (const r of eligible) {
      const updated = await trx
        .updateTable('withdrawals')
        .set({ payout_batch_id: batch.id, version: r.version + 1, updated_at: sql<Date>`now()` })
        .where('id', '=', r.id)
        .where('version', '=', r.version)
        .executeTakeFirst();
      if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    }
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'payout_batch.created', entityType: 'payout_batch', entityId: batch.id, after: { itemCount: eligible.length, totalIrr: total.toString() }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    // The file itself (with IBANs) is served by GET so it is never stored in the idempotency table.
    return okResult(201, { batch: { id: batch.id, itemCount: eligible.length, totalIrr: total.toString(), createdAt: batch.created_at.toISOString() } });
  }

  /** CSV payout file (`withdrawal_id,amount_irr,iban,holder_name`). Contains IBANs: staff only, audited. */
  async payoutFile(staffId: string, batchId: string, meta: RequestMeta): Promise<string | null> {
    const rows = await this.db.selectFrom('withdrawals').selectAll().where('payout_batch_id', '=', batchId).orderBy('id').execute();
    if (rows.length === 0) return null;
    await this.audit.append({ actorType: 'staff', actorId: staffId, action: 'payout_batch.file_downloaded', entityType: 'payout_batch', entityId: batchId, ip: meta.ip, userAgent: meta.userAgent });
    return this.renderPayoutFile(this.db, rows);
  }

  private async renderPayoutFile(db: Db, rows: readonly WithdrawalRow[]): Promise<string> {
    const instruments = await db
      .selectFrom('bank_instruments')
      .select(['id', 'number_enc', 'holder_name'])
      .where('id', 'in', rows.map((r) => r.bank_instrument_id))
      .execute();
    const byId = new Map(instruments.map((i) => [i.id, i]));
    const lines = rows.map((r) => {
      const i = byId.get(r.bank_instrument_id)!;
      const holder = (i.holder_name ?? '').replace(/[,\r\n]/g, ' ');
      return `${r.id},${r.amount_irr.toString()},${this.pii.decrypt(i.number_enc)},${holder}`;
    });
    return ['withdrawal_id,amount_irr,iban,holder_name', ...lines].join('\n') + '\n';
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  async listForCustomer(customerId: string): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('withdrawals as w')
      .innerJoin('bank_instruments as b', 'b.id', 'w.bank_instrument_id')
      .selectAll('w')
      .select(['b.masked', 'b.bank_code'])
      .where('w.customer_id', '=', customerId)
      .orderBy('w.created_at', 'desc')
      .limit(100)
      .execute();
    return rows.map((r) => withdrawalView(r, r.masked, r.bank_code));
  }

  async getForCustomer(customerId: string, id: string): Promise<JsonValue | null> {
    const r = await this.db
      .selectFrom('withdrawals as w')
      .innerJoin('bank_instruments as b', 'b.id', 'w.bank_instrument_id')
      .selectAll('w')
      .select(['b.masked', 'b.bank_code'])
      .where('w.customer_id', '=', customerId)
      .where('w.id', '=', id)
      .executeTakeFirst();
    return r ? withdrawalView(r, r.masked, r.bank_code) : null;
  }

  async staffList(filter: { state?: WithdrawalState | undefined; customerId?: string | undefined }): Promise<JsonValue[]> {
    let q = this.db
      .selectFrom('withdrawals as w')
      .innerJoin('bank_instruments as b', 'b.id', 'w.bank_instrument_id')
      .selectAll('w')
      .select(['b.masked', 'b.holder_name'])
      .orderBy('w.created_at', 'asc')
      .limit(200);
    if (filter.state) q = q.where('w.state', '=', filter.state);
    if (filter.customerId) q = q.where('w.customer_id', '=', filter.customerId);
    const rows = await q.execute();
    return rows.map((r) => ({
      ...(withdrawalView(r, r.masked) as Record<string, JsonValue>),
      customerId: r.customer_id,
      holderName: r.holder_name,
      holdUntil: iso(r.hold_until),
      firstApprovedBy: r.first_approved_by,
      paidBy: r.paid_by,
      returnReason: r.return_reason,
    }));
  }

  // -------------------------------------------------------------------------
  private async lock(trx: Db, id: string, customerId?: string): Promise<WithdrawalRow | undefined> {
    let q = trx.selectFrom('withdrawals').selectAll().where('id', '=', id);
    if (customerId) q = q.where('customer_id', '=', customerId);
    return q.forUpdate().executeTakeFirst();
  }

  private async transition(
    trx: Db,
    w: WithdrawalRow,
    event: WithdrawalEvent,
    patch: WithdrawalPatch,
    actor: Actor,
    meta?: RequestMeta,
  ): Promise<WithdrawalRow> {
    const to = withdrawalMachine.next(w.state, event);
    const updated = await trx
      .updateTable('withdrawals')
      .set({ ...patch, state: to, version: w.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', w.id)
      .where('state', '=', w.state)
      .where('version', '=', w.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.audit.append(
      {
        actorType: actor.type,
        actorId: actor.type === 'system' ? null : actor.id,
        action: `withdrawal.${event}`,
        entityType: 'withdrawal',
        entityId: w.id,
        before: { state: w.state },
        after: { state: to, holdReason: updated.hold_reason },
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
      },
      trx,
    );
    return updated;
  }
}
