import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { depositSubmitSchema, ErrorCode, withdrawOtpRequestSchema, withdrawRequestSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { ApiException, getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { CustomerContextLoader } from '../../common/customer-context.js';
import { idempotent, idempotentWithPrepare, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { checkUpload } from '../../common/uploads.js';
import { DepositService } from '../application/deposit.service.js';
import { WithdrawalService } from '../application/withdrawal.service.js';

@Controller('v1')
@UseGuards(CustomerGuard)
export class CustomerPaymentsController {
  constructor(
    @Inject(DepositService) private readonly deposits: DepositService,
    @Inject(WithdrawalService) private readonly withdrawals: WithdrawalService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(CustomerContextLoader) private readonly customers: CustomerContextLoader,
  ) {}

  @Get('deposit/info')
  depositInfo(): Promise<JsonValue> {
    return this.deposits.depositInfo();
  }

  @Get('deposits')
  async listDeposits(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { deposits: await this.deposits.listForCustomer(customer.id) };
  }

  @Get('deposits/:id')
  async getDeposit(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const deposit = await this.deposits.getForCustomer(customer.id, parseId(rawId));
    if (!deposit) throw notFound('Deposit');
    return { deposit };
  }

  @Post('deposits')
  async submitDeposit(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(depositSubmitSchema, raw);
    const customer = await this.customers.load(principal);
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/deposits', request: body },
      async () => {
        if (!body.receipt) return null;
        const upload = checkUpload(body.receipt.dataBase64, body.receipt.contentType, ['image/jpeg', 'image/png']);
        if (!upload) throw new ApiException(400, ErrorCode.UPLOAD_REJECTED, 'Receipt image rejected (type or size)');
        return this.deposits.storeReceipt(customer.id, upload);
      },
      (trx, receiptKey) => this.deposits.submit(trx, customer, body, receiptKey, meta),
    );
  }

  @Get('withdrawals')
  async listWithdrawals(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { withdrawals: await this.withdrawals.listForCustomer(customer.id) };
  }

  @Get('withdrawals/:id')
  async getWithdrawal(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const withdrawal = await this.withdrawals.getForCustomer(customer.id, parseId(rawId));
    if (!withdrawal) throw notFound('Withdrawal');
    return { withdrawal };
  }

  /** Step 1: SMS step-up code bound to this amount + IBAN. */
  @Post('withdrawals/otp')
  async withdrawalOtp(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(withdrawOtpRequestSchema, raw);
    const customer = await this.customers.load(principal);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/withdrawals/otp', request: body },
      (trx) => this.withdrawals.requestStepUp(trx, customer, body, meta),
    );
  }

  /** Step 2: the request itself, confirmed with the code; places the hold. */
  @Post('withdrawals')
  async requestWithdrawal(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(withdrawRequestSchema, raw);
    const customer = await this.customers.load(principal);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/withdrawals', request: body },
      (trx) => this.withdrawals.request(trx, customer, body, meta),
    );
  }

  @Post('withdrawals/:id/cancel')
  async cancelWithdrawal(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: `POST /v1/withdrawals/${id}/cancel`, request: { id } },
      (trx) => this.withdrawals.cancel(trx, customer.id, id, meta),
    );
  }
}
