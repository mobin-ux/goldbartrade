import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type KycCheckOutcome, type KycDocumentKind } from '@sharghi/contracts';
import { sql } from 'kysely';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { BankInstrumentStatus, JsonValue, KycRequestState } from '../../../../db/types.js';
import { OBJECT_STORAGE_PORT, type ObjectStoragePort } from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { maskMobile } from '../../common/identifiers.js';
import { PiiCipher } from '../../common/pii-cipher.js';
import { iso } from '../../common/results.js';
import { sniffContentType } from '../../common/uploads.js';
import { KycService } from './kyc.service.js';

const tehranToday = sql<Date>`(now() AT TIME ZONE 'Asia/Tehran')::date::timestamp AT TIME ZONE 'Asia/Tehran'`;
const DECIDED = ['APPROVED', 'REJECTED', 'CORRECTION_REQUESTED'] as const;

const inquiryOutcome = (v: JsonValue | undefined): KycCheckOutcome => (v === 'match' || v === 'mismatch' || v === 'unknown' ? v : 'pending');

function bankOutcome(status: BankInstrumentStatus | undefined): KycCheckOutcome {
  if (status === undefined) return 'none';
  if (status === 'VERIFIED') return 'match';
  if (status === 'REJECTED') return 'mismatch';
  return status === 'UNKNOWN' ? 'unknown' : 'pending';
}

interface L1Row {
  state: KycRequestState;
  check_result: string | null;
  check_detail: JsonValue | null;
  created_at: Date;
}

/**
 * The two level 1 inquiries. From check_detail when the request kept it (migration 027); an older
 * approved request passed both; an older open one cannot say which failed.
 */
function inquiries(l1: L1Row | undefined, customerLevel: string): { mobile: KycCheckOutcome; registry: KycCheckOutcome } {
  const detail = l1?.check_detail;
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    return { mobile: inquiryOutcome(detail['mobile']), registry: inquiryOutcome(detail['registry']) };
  }
  if (l1?.state === 'APPROVED' || (customerLevel !== 'L0' && l1 === undefined)) {
    return { mobile: 'match', registry: 'match' };
  }
  if (!l1) return { mobile: 'pending', registry: 'pending' };
  return l1.check_result === 'match' ? { mobile: 'match', registry: 'match' } : { mobile: 'unknown', registry: 'unknown' };
}

/** AdminKyc read model: the review queue with each automatic check, today's figures and the tiers. */
@Injectable()
export class StaffKycView {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async queue(state: KycRequestState): Promise<JsonValue> {
    const [requests, agg, reason, tiers] = await Promise.all([
      this.rows(state),
      this.db
        .selectFrom('kyc_requests')
        .select((eb) => [
          eb.fn.countAll<string>().filterWhere('state', '=', 'UNDER_REVIEW').as('pending'),
          sql<Date | null>`min(created_at) FILTER (WHERE state = 'UNDER_REVIEW')`.as('oldest'),
          sql<string>`count(*) FILTER (WHERE state = 'APPROVED' AND decided_at >= ${tehranToday} AND reviewed_by IS NULL)`.as('auto_today'),
          sql<string>`count(*) FILTER (WHERE state = 'APPROVED' AND decided_at >= ${tehranToday} AND reviewed_by IS NOT NULL)`.as('manual_today'),
          sql<string>`count(*) FILTER (WHERE state = 'REJECTED' AND decided_at >= ${tehranToday})`.as('rejected_today'),
          sql<string | null>`round(avg(extract(epoch FROM decided_at - created_at)) FILTER (WHERE reviewed_by IS NOT NULL AND state IN (${sql.join([...DECIDED])}) AND decided_at >= ${tehranToday}))`.as('avg_review'),
        ])
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('kyc_requests')
        .select(['reason', (eb) => eb.fn.countAll<string>().as('n')])
        .where('state', '=', 'REJECTED')
        .where('reason', 'is not', null)
        .where('decided_at', '>=', tehranToday)
        .groupBy('reason')
        .orderBy('n', 'desc')
        .orderBy('reason')
        .limit(1)
        .executeTakeFirst(),
      this.kyc.getTiers(),
    ]);
    const tier = (level: string): JsonValue => {
      const v = tiers[level];
      if (!v) return null;
      const str = (n: number | null): string | null => (n === null ? null : BigInt(n).toString());
      return { maxOrderMg: str(v.maxOrderMg), dailyBuyToman: str(v.dailyBuyToman), dailyWithdrawalToman: str(v.dailyWithdrawalToman) };
    };
    return {
      requests,
      kpis: {
        pending: Number(agg.pending),
        oldestPendingAt: iso(agg.oldest),
        approvedTodayAuto: Number(agg.auto_today),
        approvedTodayManual: Number(agg.manual_today),
        rejectedToday: Number(agg.rejected_today),
        topRejectReasonToday: reason?.reason ?? null,
        avgReviewSeconds: agg.avg_review === null ? null : Number(agg.avg_review),
      },
      tiers: { L1: tier('L1'), L2: tier('L2'), L3: tier('L3') },
    };
  }

  private async rows(state: KycRequestState): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('kyc_requests as r')
      .innerJoin('customers as c', 'c.id', 'r.customer_id')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'r.customer_id')
      .select([
        'r.id',
        'r.customer_id',
        'r.level',
        'r.state',
        'r.check_result',
        'r.check_detail',
        'r.reason',
        'r.created_at',
        'c.mobile_e164',
        'p.kyc_level',
        'p.first_name',
        'p.last_name',
        'p.national_id_masked',
      ])
      .where('r.state', '=', state)
      .orderBy('r.created_at', 'desc')
      .orderBy('r.id', 'desc')
      .limit(200)
      .execute();
    if (rows.length === 0) return [];
    const customerIds = [...new Set(rows.map((r) => r.customer_id))];
    const [l1s, banks, docs] = await Promise.all([
      this.db
        .selectFrom('kyc_requests')
        .distinctOn('customer_id')
        .select(['customer_id', 'state', 'check_result', 'check_detail', 'created_at'])
        .where('customer_id', 'in', customerIds)
        .where('level', '=', 'L1')
        .orderBy('customer_id')
        .orderBy('created_at', 'desc')
        .execute(),
      this.db
        .selectFrom('bank_instruments')
        .distinctOn('customer_id')
        .select(['customer_id', 'kind', 'masked', 'holder_name', 'status', 'verified_at', 'created_at'])
        .where('customer_id', 'in', customerIds)
        .where('status', '<>', 'DELETED')
        .orderBy('customer_id')
        .orderBy('created_at', 'desc')
        .execute(),
      this.db
        .selectFrom('kyc_documents')
        .select(['kyc_request_id', 'kind', 'content_type', 'size_bytes'])
        .where('kyc_request_id', 'in', rows.map((r) => r.id))
        .orderBy('kind')
        .execute(),
    ]);
    const l1Of = new Map(l1s.map((l) => [l.customer_id, l]));
    const bankOf = new Map(banks.map((b) => [b.customer_id, b]));
    return rows.map((r) => {
      const level = r.kyc_level ?? 'L0';
      const l1 = r.level === 'L1' ? r : l1Of.get(r.customer_id);
      const bank = bankOf.get(r.customer_id);
      return {
        id: r.id,
        customerId: r.customer_id,
        level: r.level,
        customerLevel: level,
        state: r.state,
        checkResult: r.check_result,
        reason: r.reason,
        name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
        mobileMasked: maskMobile(r.mobile_e164),
        nationalIdMasked: r.national_id_masked,
        createdAt: r.created_at.toISOString(),
        checks: {
          ...inquiries(l1, level),
          bank: bankOutcome(bank?.status),
          inquiredAt: l1 ? l1.created_at.toISOString() : null,
          bankCheckedAt: bank ? (bank.verified_at ?? bank.created_at).toISOString() : null,
        },
        bank: bank ? { kind: bank.kind, masked: bank.masked, holderName: bank.holder_name } : null,
        documents: docs.filter((d) => d.kyc_request_id === r.id).map((d) => ({ kind: d.kind, contentType: d.content_type, sizeBytes: d.size_bytes })),
      };
    });
  }

  /** The birth date the customer gave (to compare with the registry); each reading is audited. */
  async identity(requestId: string, staffId: string, meta: RequestMeta): Promise<JsonValue> {
    const r = await this.db
      .selectFrom('kyc_requests as r')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'r.customer_id')
      .select(['r.id', 'p.birth_date_enc'])
      .where('r.id', '=', requestId)
      .executeTakeFirst();
    if (!r) throw new ApiException(404, ErrorCode.NOT_FOUND, 'KYC request not found');
    await this.audit.append({ actorType: 'staff', actorId: staffId, action: 'kyc.identity_viewed', entityType: 'kyc_request', entityId: r.id, ip: meta.ip, userAgent: meta.userAgent });
    return { id: r.id, birthDate: r.birth_date_enc ? this.pii.decrypt(r.birth_date_enc) : null };
  }

  /** A level 3 document as uploaded, served only when its bytes still sniff as an image or video. */
  async document(requestId: string, kind: KycDocumentKind, staffId: string, meta: RequestMeta): Promise<{ bytes: Uint8Array; contentType: string }> {
    const d = await this.db
      .selectFrom('kyc_documents')
      .select(['id', 'object_key'])
      .where('kyc_request_id', '=', requestId)
      .where('kind', '=', kind)
      .executeTakeFirst();
    if (!d) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Document not found');
    const bytes = await this.storage.getObject(d.object_key);
    const type = bytes ? sniffContentType(bytes) : null;
    const expected = kind === 'NATIONAL_ID_CARD' ? 'image/' : 'video/';
    if (!bytes || !type?.startsWith(expected)) throw new ApiException(404, ErrorCode.NOT_FOUND, 'The document file is missing');
    await this.audit.append({
      actorType: 'staff',
      actorId: staffId,
      action: 'kyc.document_viewed',
      entityType: 'kyc_request',
      entityId: requestId,
      after: { kind },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { bytes, contentType: type };
  }
}
