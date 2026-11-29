import { Body, Controller, Delete, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { bankInstrumentAddSchema, ErrorCode, kycDocumentUploadSchema, kycL1SubmitSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { ApiException, getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { idempotent, idempotentWithPrepare, parseId } from '../../../platform/idempotency/http-helpers.js';
import { maskMobile, normaliseDigits } from '../../common/identifiers.js';
import { checkUpload } from '../../common/uploads.js';
import { BankInstrumentService } from '../application/bank-instrument.service.js';
import { KycService } from '../application/kyc.service.js';

/** Accept Persian / Arabic digits in identifiers; validation runs on Latin digits. */
function normaliseBody(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) return raw;
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'string' && k !== 'dataBase64' ? normaliseDigits(v).trim() : v]),
  );
}

@Controller('v1')
@UseGuards(CustomerGuard)
export class KycController {
  constructor(
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(BankInstrumentService) private readonly banks: BankInstrumentService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('profile')
  async profile(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { profile: await this.kyc.profile(customer, maskMobile) };
  }

  @Get('kyc')
  status(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return this.kyc.status(customer.id);
  }

  @Post('kyc/l1')
  async submitL1(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(kycL1SubmitSchema, normaliseBody(raw));
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/kyc/l1', request: body },
      () => this.kyc.inquireL1(customer.mobileE164, body),
      (trx, inquiry) => this.kyc.applyL1(trx, customer.id, inquiry, meta),
    );
  }

  @Post('kyc/l3/documents')
  async uploadL3(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(kycDocumentUploadSchema, raw);
    const allowed = body.kind === 'NATIONAL_ID_CARD' ? (['image/jpeg', 'image/png'] as const) : (['video/mp4', 'video/webm'] as const);
    const upload = checkUpload(body.dataBase64, body.contentType, allowed);
    if (!upload) {
      throw new ApiException(400, ErrorCode.UPLOAD_REJECTED, 'File rejected (type or size)');
    }
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      // the hash (not the payload) identifies the request, so megabytes are not hashed into the key row
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/kyc/l3/documents', request: { kind: body.kind, sha256: upload.sha256 } },
      () => this.kyc.storeDocument(customer.id, body.kind, upload),
      (trx, objectKey) => this.kyc.attachL3Document(trx, customer.id, { kind: body.kind, objectKey, upload }, meta),
    );
  }

  @Get('bank-accounts')
  async listBanks(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { instruments: await this.banks.list(customer.id) };
  }

  @Post('bank-accounts')
  async addBank(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const normalised = normaliseBody(raw) as Record<string, unknown>;
    if (typeof normalised['number'] === 'string') {
      normalised['number'] = normalised['number'].replace(/[\s-]/g, '').toUpperCase();
    }
    const body = parseBody(bankInstrumentAddSchema, normalised);
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/bank-accounts', request: body },
      () => this.banks.prepareAdd(customer.id, body),
      (trx, prepared) => this.banks.persistAdd(trx, customer.id, prepared, meta),
    );
  }

  @Delete('bank-accounts/:id')
  async deleteBank(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: `DELETE /v1/bank-accounts/${id}`, request: { id } },
      (trx) => this.banks.remove(trx, customer.id, id, meta),
    );
  }
}
