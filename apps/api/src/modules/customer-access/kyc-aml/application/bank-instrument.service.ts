import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { BankInstrumentKind, BankInstrumentStatus, JsonValue } from '../../../../db/types.js';
import {
  CARD_IBAN_INQUIRY_PORT,
  type CardIbanInquiryPort,
  type InquiryOutcome,
} from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { ibanBankCode, isValidCardNumber, isValidIranIban, maskCard, maskIban } from '../../common/identifiers.js';
import { PiiCipher } from '../../common/pii-cipher.js';
import { iso, okResult, refusal } from '../../common/results.js';
import { atLeast } from '../domain/kyc.state-machine.js';
import { KycService } from './kyc.service.js';

export type PreparedInstrument =
  | { ok: false; result: HandlerResult }
  | {
      ok: true;
      kind: BankInstrumentKind;
      number: string;
      outcome: InquiryOutcome;
      holderName: string | null;
      bankCode: string | null;
    };

export function instrumentView(r: {
  id: string;
  kind: BankInstrumentKind;
  masked: string;
  bank_code: string | null;
  holder_name: string | null;
  status: BankInstrumentStatus;
  created_at: Date;
}): JsonValue {
  return {
    id: r.id,
    kind: r.kind,
    masked: r.masked,
    bankCode: r.bank_code,
    holderName: r.holder_name,
    status: r.status,
    createdAt: r.created_at.toISOString(),
  };
}

const OPEN_WITHDRAWAL_STATES = ['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL'] as const;
const OPEN_DEPOSIT_STATES = ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED'] as const;

/** Customer cards and IBANs: ownership inquiry through the adapter, stored encrypted and masked. */
@Injectable()
export class BankInstrumentService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(CARD_IBAN_INQUIRY_PORT) private readonly inquiry: CardIbanInquiryPort,
  ) {}

  /** Validation + ownership inquiry. Runs OUTSIDE any transaction (adapter call). */
  async prepareAdd(customerId: string, input: { kind: BankInstrumentKind; number: string }): Promise<PreparedInstrument> {
    if (input.kind === 'CARD' && !isValidCardNumber(input.number)) {
      return { ok: false, result: refusal(400, ErrorCode.CARD_NUMBER_INVALID, 'Card number is not valid') };
    }
    if (input.kind === 'IBAN' && !isValidIranIban(input.number)) {
      return { ok: false, result: refusal(400, ErrorCode.IBAN_INVALID, 'IBAN is not valid') };
    }
    const profile = await this.db
      .selectFrom('customer_profiles')
      .select(['kyc_level', 'national_id_enc'])
      .where('customer_id', '=', customerId)
      .executeTakeFirst();
    if (!profile || profile.national_id_enc === null || !atLeast(profile.kyc_level, 'L1')) {
      return { ok: false, result: refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Level 1 verification is required first') };
    }
    const nationalId = this.pii.decrypt(profile.national_id_enc);
    let outcome: InquiryOutcome = 'unknown';
    let holderName: string | null = null;
    let bankCode: string | null = input.kind === 'IBAN' ? ibanBankCode(input.number) : null;
    try {
      const res = await this.inquiry.inquire({ kind: input.kind, number: input.number, nationalId });
      outcome = res.result;
      holderName = res.holderName;
      bankCode = res.bankCode ?? bankCode;
    } catch {
      // Timeout / provider error: UNKNOWN, never assumed to match (brief §6.2 sagas).
      outcome = 'unknown';
    }
    return { ok: true, kind: input.kind, number: input.number, outcome, holderName, bankCode };
  }

  async persistAdd(trx: Db, customerId: string, prepared: PreparedInstrument, meta: RequestMeta): Promise<HandlerResult> {
    if (!prepared.ok) {
      return prepared.result;
    }
    const status: BankInstrumentStatus =
      prepared.outcome === 'match' ? 'VERIFIED' : prepared.outcome === 'mismatch' ? 'REJECTED' : 'UNKNOWN';
    const row = await trx
        .insertInto('bank_instruments')
        .values({
          customer_id: customerId,
          kind: prepared.kind,
          number_enc: this.pii.encrypt(prepared.number),
          number_index: this.pii.blindIndex('bank_number', prepared.number),
          masked: prepared.kind === 'CARD' ? maskCard(prepared.number) : maskIban(prepared.number),
          bank_code: prepared.bankCode,
          holder_name: status === 'VERIFIED' ? prepared.holderName : null,
          status,
          inquiry_result: prepared.outcome,
          ...(status === 'VERIFIED' ? { verified_at: sql<Date>`now()` } : {}),
        })
        .onConflict((oc) => oc.columns(['customer_id', 'kind', 'number_index']).where('status', '<>', 'DELETED').doNothing())
        .returning(['id', 'kind', 'masked', 'bank_code', 'holder_name', 'status', 'created_at'])
        .executeTakeFirst();
    if (!row) {
      return refusal(409, ErrorCode.BANK_INSTRUMENT_DUPLICATE, 'This account is already registered');
    }
    let promoted = false;
    if (status === 'VERIFIED') {
      promoted = await this.kyc.promoteToL2IfEligible(trx, customerId);
    }
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customerId,
        action: 'bank_instrument.added',
        entityType: 'bank_instrument',
        entityId: row.id,
        after: { kind: row.kind, status: row.status, promotedToL2: promoted },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(201, { instrument: instrumentView(row), promotedToL2: promoted });
  }

  async list(customerId: string): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('bank_instruments')
      .select(['id', 'kind', 'masked', 'bank_code', 'holder_name', 'status', 'created_at'])
      .where('customer_id', '=', customerId)
      .where('status', '<>', 'DELETED')
      .orderBy('created_at', 'desc')
      .execute();
    return rows.map(instrumentView);
  }

  async remove(trx: Db, customerId: string, instrumentId: string, meta: RequestMeta): Promise<HandlerResult> {
    const row = await trx
      .selectFrom('bank_instruments')
      .select(['id', 'status', 'version', 'kind'])
      .where('id', '=', instrumentId)
      .where('customer_id', '=', customerId)
      .forUpdate()
      .executeTakeFirst();
    if (!row || row.status === 'DELETED') {
      return refusal(404, ErrorCode.NOT_FOUND, 'Bank account not found');
    }
    const [openWithdrawal, openDeposit] = await Promise.all([
      trx
        .selectFrom('withdrawals')
        .select('id')
        .where('bank_instrument_id', '=', row.id)
        .where('state', 'in', OPEN_WITHDRAWAL_STATES)
        .executeTakeFirst(),
      trx
        .selectFrom('deposits')
        .select('id')
        .where('source_instrument_id', '=', row.id)
        .where('state', 'in', OPEN_DEPOSIT_STATES)
        .executeTakeFirst(),
    ]);
    if (openWithdrawal || openDeposit) {
      return refusal(409, ErrorCode.BANK_INSTRUMENT_IN_USE, 'The account has an open deposit or withdrawal');
    }
    await trx
      .updateTable('bank_instruments')
      .set({ status: 'DELETED', deleted_at: sql<Date>`now()`, version: row.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', row.id)
      .where('version', '=', row.version)
      .execute();
    await this.audit.append(
      { actorType: 'customer', actorId: customerId, action: 'bank_instrument.deleted', entityType: 'bank_instrument', entityId: row.id, before: { status: row.status }, after: { status: 'DELETED' }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return okResult(200, { ok: true, deletedAt: iso(new Date()) });
  }
}
