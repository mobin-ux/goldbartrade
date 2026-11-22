import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue, KycLevel, KycRequestLevel, KycRequestState } from '../../../../db/types.js';
import {
  IDENTITY_INQUIRY_PORT,
  OBJECT_STORAGE_PORT,
  type IdentityInquiryPort,
  type InquiryOutcome,
  type ObjectStoragePort,
} from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { isValidNationalId, maskNationalId } from '../../common/identifiers.js';
import { PiiCipher } from '../../common/pii-cipher.js';
import { concurrentModification, iso, okResult, refusal } from '../../common/results.js';
import type { CheckedUpload } from '../../common/uploads.js';
import {
  atLeast,
  decideL1,
  kycMachine,
  levelAfterApproval,
  type KycEvent,
  type TierLimits,
} from '../domain/kyc.state-machine.js';

export interface L1Inquiry {
  nationalId: string;
  birthDate: string;
  mobileMatch: InquiryOutcome;
  registry: { result: 'match'; firstName: string; lastName: string } | { result: 'mismatch' | 'unknown' };
}

export interface StaffActor {
  id: string;
  permissions: ReadonlySet<string>;
}

function requestView(r: {
  id: string;
  level: KycRequestLevel;
  state: string;
  check_result: string | null;
  reason: string | null;
  created_at: Date;
  decided_at: Date | null;
}): JsonValue {
  return {
    id: r.id,
    level: r.level,
    state: r.state,
    checkResult: r.check_result,
    reason: r.reason,
    createdAt: r.created_at.toISOString(),
    decidedAt: iso(r.decided_at),
  };
}

/** KYC tiers (brief §11). Tier definitions and limits come from the `kyc.tier_limits` setting. */
@Injectable()
export class KycService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
    @Inject(IDENTITY_INQUIRY_PORT) private readonly identity: IdentityInquiryPort,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  async getLevel(customerId: string, trx?: Db): Promise<KycLevel> {
    const row = await (trx ?? this.db)
      .selectFrom('customer_profiles')
      .select('kyc_level')
      .where('customer_id', '=', customerId)
      .executeTakeFirst();
    return row?.kyc_level ?? 'L0';
  }

  async getTiers(trx?: Db): Promise<Record<string, TierLimits>> {
    return (await this.settings.getJson('kyc.tier_limits', trx)) as unknown as Record<string, TierLimits>;
  }

  async status(customerId: string): Promise<JsonValue> {
    const [level, tiers, requests] = await Promise.all([
      this.getLevel(customerId),
      this.getTiers(),
      this.db
        .selectFrom('kyc_requests')
        .select(['id', 'level', 'state', 'check_result', 'reason', 'created_at', 'decided_at'])
        .where('customer_id', '=', customerId)
        .orderBy('created_at', 'desc')
        .limit(20)
        .execute(),
    ]);
    const str = (v: number | null): string | null => (v === null ? null : BigInt(v).toString());
    return {
      level,
      tiers: Object.fromEntries(
        Object.entries(tiers).map(([k, v]) => [
          k,
          { maxOrderMg: str(v.maxOrderMg), dailyBuyToman: str(v.dailyBuyToman), dailyWithdrawalToman: str(v.dailyWithdrawalToman) },
        ]),
      ),
      requests: requests.map(requestView),
    };
  }

  /** Customer's own profile, masked (brief §11: identifiers masked by default). */
  async profile(customer: { id: string; mobileE164: string }, maskMobile: (m: string) => string): Promise<JsonValue> {
    const p = await this.db
      .selectFrom('customer_profiles as p')
      .rightJoin('customers as c', 'c.id', 'p.customer_id')
      .select(['c.id', 'c.status', 'p.kyc_level', 'p.first_name', 'p.last_name', 'p.national_id_masked'])
      .where('c.id', '=', customer.id)
      .executeTakeFirstOrThrow();
    return {
      customerId: customer.id,
      mobileMasked: maskMobile(customer.mobileE164),
      level: p.kyc_level ?? 'L0',
      firstName: p.first_name,
      lastName: p.last_name,
      nationalIdMasked: p.national_id_masked,
      status: p.status,
    };
  }

  // -------------------------------------------------------------------------
  // L1: national ID + birth date, checked through the identity adapter (outside any transaction)
  // -------------------------------------------------------------------------
  async inquireL1(mobileE164: string, input: { nationalId: string; birthDate: string }): Promise<L1Inquiry> {
    const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };
    const [mobileMatch, registry] = await Promise.all([
      safe(() => this.identity.matchMobileNationalId(mobileE164, input.nationalId), 'unknown' as InquiryOutcome),
      safe(() => this.identity.civilRegistry(input.nationalId, input.birthDate), { result: 'unknown' as const }),
    ]);
    return { nationalId: input.nationalId, birthDate: input.birthDate, mobileMatch, registry };
  }

  async applyL1(trx: Db, customerId: string, inquiry: L1Inquiry, meta: RequestMeta): Promise<HandlerResult> {
    if (!isValidNationalId(inquiry.nationalId)) {
      return refusal(400, ErrorCode.NATIONAL_ID_INVALID, 'National ID is not valid');
    }
    await trx
      .insertInto('customer_profiles')
      .values({ customer_id: customerId })
      .onConflict((oc) => oc.column('customer_id').doNothing())
      .execute();
    const profile = await trx
      .selectFrom('customer_profiles')
      .selectAll()
      .where('customer_id', '=', customerId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (atLeast(profile.kyc_level, 'L1')) {
      return refusal(409, ErrorCode.ILLEGAL_STATE, 'Level 1 is already verified');
    }
    const index = this.pii.blindIndex('national_id', inquiry.nationalId);
    const owner = await trx
      .selectFrom('customer_profiles')
      .select('customer_id')
      .where('national_id_index', '=', index)
      .where('customer_id', '<>', customerId)
      .executeTakeFirst();
    if (owner) {
      await this.audit.append(
        { actorType: 'customer', actorId: customerId, action: 'kyc.l1.national_id_in_use', entityType: 'customer', entityId: customerId, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return refusal(409, ErrorCode.NATIONAL_ID_IN_USE, 'National ID is registered to another account');
    }
    const open = await trx
      .selectFrom('kyc_requests')
      .select('id')
      .where('customer_id', '=', customerId)
      .where('level', '=', 'L1')
      .where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW'])
      .executeTakeFirst();
    if (open) {
      return refusal(409, ErrorCode.ILLEGAL_STATE, 'A level 1 request is already under review');
    }

    const registryResult = inquiry.registry.result;
    const decision = decideL1(inquiry.mobileMatch, registryResult);
    const checkResult: InquiryOutcome =
      decision === 'autoApprove' ? 'match' : [inquiry.mobileMatch, registryResult].includes('mismatch') ? 'mismatch' : 'unknown';
    const names = inquiry.registry.result === 'match' ? inquiry.registry : null;

    await trx
      .updateTable('customer_profiles')
      .set({
        national_id_enc: this.pii.encrypt(inquiry.nationalId),
        national_id_index: index,
        national_id_masked: maskNationalId(inquiry.nationalId),
        birth_date_enc: this.pii.encrypt(inquiry.birthDate),
        first_name: names?.firstName ?? profile.first_name,
        last_name: names?.lastName ?? profile.last_name,
        kyc_level: decision === 'autoApprove' ? 'L1' : profile.kyc_level,
        version: profile.version + 1,
        updated_at: sql<Date>`now()`,
      })
      .where('customer_id', '=', customerId)
      .execute();

    const nextState = kycMachine.next('SUBMITTED', decision);
    const request = await trx
      .insertInto('kyc_requests')
      .values({
        customer_id: customerId,
        level: 'L1',
        state: nextState,
        check_result: checkResult,
        ...(nextState === 'APPROVED' ? { decided_at: sql<Date>`now()` } : {}),
      })
      .returning(['id', 'level', 'state', 'check_result', 'reason', 'created_at', 'decided_at'])
      .executeTakeFirstOrThrow();

    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customerId,
        action: 'kyc.l1.submitted',
        entityType: 'kyc_request',
        entityId: request.id,
        after: { state: request.state, checkResult },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    if (request.state === 'APPROVED') {
      await this.outbox.enqueue(
        { type: 'kyc.decided', aggregateType: 'kyc_request', aggregateId: request.id, payload: { customerId, level: 'L1', state: 'APPROVED' } },
        trx,
      );
    }
    return okResult(201, { request: requestView(request), level: request.state === 'APPROVED' ? 'L1' : profile.kyc_level });
  }

  /** L2 = L1 + a bank account in the customer's own name (called when an instrument verifies). */
  async promoteToL2IfEligible(trx: Db, customerId: string): Promise<boolean> {
    const profile = await trx
      .selectFrom('customer_profiles')
      .select(['kyc_level', 'version'])
      .where('customer_id', '=', customerId)
      .forUpdate()
      .executeTakeFirst();
    if (!profile || profile.kyc_level !== 'L1') {
      return false;
    }
    await trx
      .updateTable('customer_profiles')
      .set({ kyc_level: 'L2', version: profile.version + 1, updated_at: sql<Date>`now()` })
      .where('customer_id', '=', customerId)
      .execute();
    const request = await trx
      .insertInto('kyc_requests')
      .values({ customer_id: customerId, level: 'L2', state: kycMachine.next('SUBMITTED', 'autoApprove'), check_result: 'match', decided_at: sql<Date>`now()` })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'system', action: 'kyc.level_changed', entityType: 'customer', entityId: customerId, before: { level: 'L1' }, after: { level: 'L2', requestId: request.id } },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'kyc.decided', aggregateType: 'kyc_request', aggregateId: request.id, payload: { customerId, level: 'L2', state: 'APPROVED' } },
      trx,
    );
    return true;
  }

  // -------------------------------------------------------------------------
  // L3: national ID card image + selfie video (stub: stored, then manual review)
  // -------------------------------------------------------------------------
  /** Store the object BEFORE the transaction; the key is content-addressed so a retry is harmless. */
  async storeDocument(customerId: string, kind: string, upload: CheckedUpload): Promise<string> {
    const key = `kyc/${customerId}/${kind.toLowerCase()}/${upload.sha256}`;
    await this.storage.putObject(key, upload.bytes, upload.contentType);
    return key;
  }

  async attachL3Document(
    trx: Db,
    customerId: string,
    doc: { kind: 'NATIONAL_ID_CARD' | 'SELFIE_VIDEO'; objectKey: string; upload: CheckedUpload },
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    const level = await this.getLevel(customerId, trx);
    if (!atLeast(level, 'L2')) {
      return refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Level 2 is required before level 3 documents');
    }
    if (level === 'L3') {
      return refusal(409, ErrorCode.ILLEGAL_STATE, 'Level 3 is already verified');
    }
    let request = await trx
      .selectFrom('kyc_requests')
      .select(['id', 'state', 'version'])
      .where('customer_id', '=', customerId)
      .where('level', '=', 'L3')
      .where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW'])
      .forUpdate()
      .executeTakeFirst();
    if (request?.state === 'UNDER_REVIEW') {
      return refusal(409, ErrorCode.ILLEGAL_STATE, 'Level 3 documents are already under review');
    }
    if (!request) {
      request = await trx
        .insertInto('kyc_requests')
        .values({ customer_id: customerId, level: 'L3' })
        .returning(['id', 'state', 'version'])
        .executeTakeFirstOrThrow();
    }
    const inserted = await trx
      .insertInto('kyc_documents')
      .values({
        kyc_request_id: request.id,
        customer_id: customerId,
        kind: doc.kind,
        object_key: doc.objectKey,
        content_type: doc.upload.contentType,
        size_bytes: doc.upload.bytes.length,
        sha256: doc.upload.sha256,
      })
      .onConflict((oc) => oc.columns(['kyc_request_id', 'kind']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!inserted) {
      return refusal(409, ErrorCode.ILLEGAL_STATE, 'This document was already uploaded');
    }
    const kinds = await trx.selectFrom('kyc_documents').select('kind').where('kyc_request_id', '=', request.id).execute();
    let state: string = request.state;
    if (kinds.length === 2) {
      state = kycMachine.next('SUBMITTED', 'escalate');
      const updated = await trx
        .updateTable('kyc_requests')
        .set({ state: 'UNDER_REVIEW', version: request.version + 1, updated_at: sql<Date>`now()` })
        .where('id', '=', request.id)
        .where('version', '=', request.version)
        .executeTakeFirst();
      if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    }
    await this.audit.append(
      { actorType: 'customer', actorId: customerId, action: 'kyc.l3.document_uploaded', entityType: 'kyc_request', entityId: request.id, after: { kind: doc.kind, state }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return okResult(201, { requestId: request.id, state, documents: kinds.map((k) => k.kind) });
  }

  // -------------------------------------------------------------------------
  // Staff review queue
  // -------------------------------------------------------------------------
  async staffList(state: string | undefined): Promise<JsonValue[]> {
    let q = this.db
      .selectFrom('kyc_requests as r')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'r.customer_id')
      .select(['r.id', 'r.customer_id', 'r.level', 'r.state', 'r.check_result', 'r.reason', 'r.created_at', 'r.decided_at', 'p.kyc_level', 'p.first_name', 'p.last_name', 'p.national_id_masked'])
      .orderBy('r.created_at', 'asc')
      .limit(200);
    if (state) {
      q = q.where('r.state', '=', state as KycRequestState);
    }
    const rows = await q.execute();
    const docs = rows.length
      ? await this.db.selectFrom('kyc_documents').select(['kyc_request_id', 'kind', 'content_type', 'size_bytes']).where('kyc_request_id', 'in', rows.map((r) => r.id)).execute()
      : [];
    return rows.map((r) => ({
      ...(requestView(r) as Record<string, JsonValue>),
      customerId: r.customer_id,
      customerLevel: r.kyc_level ?? 'L0',
      name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
      nationalIdMasked: r.national_id_masked,
      documents: docs.filter((d) => d.kyc_request_id === r.id).map((d) => ({ kind: d.kind, contentType: d.content_type, sizeBytes: d.size_bytes })),
    }));
  }

  async staffDecide(
    trx: Db,
    staff: StaffActor,
    requestId: string,
    event: Extract<KycEvent, 'approve' | 'reject' | 'requestCorrection'>,
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    const req = await trx
      .selectFrom('kyc_requests')
      .select(['id', 'customer_id', 'level', 'state', 'version', 'check_result', 'reason', 'created_at', 'decided_at'])
      .where('id', '=', requestId)
      .forUpdate()
      .executeTakeFirst();
    if (!req) {
      return refusal(404, ErrorCode.NOT_FOUND, 'KYC request not found');
    }
    if (!kycMachine.can(req.state, event)) {
      return refusal(409, ErrorCode.ILLEGAL_STATE, `Cannot ${event} a request in ${req.state}`);
    }
    if (event !== 'approve' && !reason) {
      return refusal(400, ErrorCode.VALIDATION, 'A reason is required');
    }
    const to = kycMachine.next(req.state, event);
    const updated = await trx
      .updateTable('kyc_requests')
      .set({ state: to, reason: reason ?? null, reviewed_by: staff.id, version: req.version + 1, updated_at: sql<Date>`now()`, decided_at: sql<Date>`now()` })
      .where('id', '=', req.id)
      .where('version', '=', req.version)
      .returning(['id', 'level', 'state', 'check_result', 'reason', 'created_at', 'decided_at'])
      .executeTakeFirst();
    if (!updated) throw concurrentModification();

    let levelChange: { before: KycLevel; after: KycLevel } | null = null;
    if (to === 'APPROVED') {
      const profile = await trx
        .selectFrom('customer_profiles')
        .select(['kyc_level', 'version', 'national_id_enc'])
        .where('customer_id', '=', req.customer_id)
        .forUpdate()
        .executeTakeFirst();
      if (!profile || profile.national_id_enc === null) {
        throw concurrentModification();
      }
      const next = levelAfterApproval(profile.kyc_level, req.level);
      if (next !== profile.kyc_level) {
        await trx
          .updateTable('customer_profiles')
          .set({ kyc_level: next, version: profile.version + 1, updated_at: sql<Date>`now()` })
          .where('customer_id', '=', req.customer_id)
          .execute();
        levelChange = { before: profile.kyc_level, after: next };
      }
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: `kyc.${event}`,
        entityType: 'kyc_request',
        entityId: req.id,
        before: { state: req.state },
        after: { state: to, reason: reason ?? null, levelChange },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'kyc.decided', aggregateType: 'kyc_request', aggregateId: req.id, payload: { customerId: req.customer_id, level: req.level, state: to } },
      trx,
    );
    return okResult(200, { request: requestView(updated) });
  }
}
