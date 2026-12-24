import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  ErrorCode,
  STAFF_DEPOSIT_GROUPS,
  STAFF_WITHDRAWAL_GROUPS,
  bankFileImportSchema,
  bankFileReadSchema,
  depositApproveSchema,
  depositBankLineSchema,
  depositRejectSchema,
  payoutBatchCreateSchema,
  statementImportSchema,
  withdrawalPaySchema,
  withdrawalReturnSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import type { JsonValue } from '../../../../db/types.js';
import { IdempotencyService, type HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { idempotent, idempotentWithPrepare, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { okResult, refusal } from '../../common/results.js';
import { WalletService } from '../../wallet/wallet.service.js';
import { BankFileService } from '../application/bank-file.service.js';
import { BankLineService } from '../application/bank-line.service.js';
import { DepositService } from '../application/deposit.service.js';
import { StaffDepositsView } from '../application/staff-deposits.view.js';
import { StaffWithdrawalsView } from '../application/staff-withdrawals.view.js';
import { StatementImportService } from '../application/statement-import.service.js';
import { WithdrawalService } from '../application/withdrawal.service.js';

const depositListQuery = z.object({ group: z.enum(STAFF_DEPOSIT_GROUPS).default('pending') });
const withdrawalListQuery = z.object({ group: z.enum(STAFF_WITHDRAWAL_GROUPS).default('pending'), q: z.string().max(64).optional() });

const actorOf = (s: StaffPrincipal) => ({ id: s.id, permissions: s.permissions });

@Controller('v1/staff/deposits')
@UseGuards(StaffGuard)
export class StaffDepositsController {
  constructor(
    @Inject(DepositService) private readonly deposits: DepositService,
    @Inject(StaffDepositsView) private readonly view: StaffDepositsView,
    @Inject(StatementImportService) private readonly statements: StatementImportService,
    @Inject(BankFileService) private readonly files: BankFileService,
    @Inject(BankLineService) private readonly lines: BankLineService,
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('approve_deposits')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(depositListQuery, raw);
    return this.view.list(q.group);
  }

  /** Segregation check: customer-funds bank account vs total customer Rial liabilities. */
  @Get('reconciliation')
  @RequirePermission('approve_deposits')
  async reconciliation(): Promise<JsonValue> {
    const r = await this.wallet.customerFundsReconciliation();
    return { bankIrr: r.bank.toString(), liabilitiesIrr: r.liabilities.toString(), differenceIrr: r.difference.toString(), balanced: r.difference === 0n };
  }

  /** AdminDeposits' receipt pane: the image the customer uploaded (viewing is audited). */
  @Get(':id/receipt')
  @RequirePermission('approve_deposits')
  async receipt(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ): Promise<Buffer> {
    const file = await this.view.receipt(parseId(rawId), staff.id, getRequestMeta(req));
    void reply.header('Content-Type', file.contentType).header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    return Buffer.from(file.bytes);
  }

  @Post('statements')
  @RequirePermission('approve_deposits')
  async importStatement(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(statementImportSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/deposits/statements', request: body },
      (trx) => this.statements.importCsv(trx, staff.id, body.csv, meta),
    );
  }

  /** Reads the bank's own file and shows how it would be understood. Stores nothing, so no key. */
  @Post('bank-file/read')
  @HttpCode(200)
  @RequirePermission('approve_deposits')
  async readBankFile(@Body() raw: unknown): Promise<JsonValue> {
    return { preview: await this.files.preview(parseBody(bankFileReadSchema, raw)) } as unknown as JsonValue;
  }

  @Post('bank-file/import')
  @RequirePermission('approve_deposits')
  async importBankFile(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(bankFileImportSchema, raw);
    const file = this.files.open(body.dataBase64);
    const meta = getRequestMeta(req);
    return idempotent(
      {
        idempotency: this.idempotency,
        req,
        reply,
        actor: { type: 'staff', id: staff.id },
        endpoint: 'POST /v1/staff/deposits/bank-file/import',
        // the hash, not megabytes of payload, identifies the request
        request: { receivingAccountId: body.receivingAccountId, mapping: body.mapping, sha256: file.sha256 },
      },
      (trx) => this.files.import(trx, staff.id, body.receivingAccountId, body.mapping, file, meta),
    );
  }

  /** Bank lines that could belong to this receipt (same amount, or same number). */
  @Get(':id/bank-lines')
  @RequirePermission('approve_deposits')
  async bankLines(@Param('id') rawId: string): Promise<JsonValue> {
    return (await this.lines.candidates(parseId(rawId))) as unknown as JsonValue;
  }

  /** Confirm the bank line of one receipt by hand; a different person must then approve. */
  @Post(':id/bank-line')
  @RequirePermission('approve_deposits')
  async recordBankLine(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(depositBankLineSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/deposits/${id}/bank-line`, request: { id, ...body } },
      (trx) => this.lines.record(trx, staff.id, id, body, meta),
    );
  }

  @Post(':id/approve')
  @RequirePermission('approve_deposits')
  async approve(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(depositApproveSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/deposits/${id}/approve`, request: { id, ...body } },
      (trx) => this.deposits.staffApprove(trx, actorOf(staff), id, body.withoutBankRecord === true, meta),
    );
  }

  @Post(':id/reject')
  @RequirePermission('approve_deposits')
  async reject(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(depositRejectSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/deposits/${id}/reject`, request: { id, ...body } },
      (trx) => this.deposits.staffReject(trx, actorOf(staff), id, body.reason, body.note, meta),
    );
  }

  /** Re-run the automatic checks (e.g. after an UNKNOWN inquiry outcome). Adapter call runs first. */
  @Post(':id/recheck')
  @RequirePermission('approve_deposits')
  async recheck(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/deposits/${id}/recheck`, request: { id } },
      () => this.deposits.runChecks(id),
      async (trx) => {
        const [deposit] = await this.view.rows({ id }, trx);
        return deposit ? okResult(200, { deposit }) : refusal(404, ErrorCode.NOT_FOUND, 'Deposit not found');
      },
    );
  }
}

@Controller('v1/staff/withdrawals')
@UseGuards(StaffGuard)
export class StaffWithdrawalsController {
  constructor(
    @Inject(WithdrawalService) private readonly withdrawals: WithdrawalService,
    @Inject(StaffWithdrawalsView) private readonly view: StaffWithdrawalsView,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('pay_withdrawals')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(withdrawalListQuery, raw);
    return this.view.list(q.group, q.q?.trim() || undefined);
  }

  @Post('payout-batches')
  @RequirePermission('pay_withdrawals')
  async createBatch(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(payoutBatchCreateSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/withdrawals/payout-batches', request: body },
      (trx) => this.withdrawals.createPayoutBatch(trx, actorOf(staff), body.withdrawalIds, meta),
    );
  }

  @Get('payout-batches/:id/file')
  @RequirePermission('pay_withdrawals')
  async batchFile(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ): Promise<string> {
    const file = await this.withdrawals.payoutFile(staff.id, parseId(rawId), getRequestMeta(req));
    if (file === null) throw notFound('Payout batch');
    void reply.header('Content-Type', 'text/csv; charset=utf-8').header('Cache-Control', 'no-store');
    return file;
  }

  private act(
    req: AuthedRequest,
    reply: FastifyReply,
    staff: StaffPrincipal,
    id: string,
    action: string,
    request: Record<string, unknown>,
    run: (trx: Db) => Promise<HandlerResult>,
  ): Promise<JsonValue> {
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/withdrawals/${id}/${action}`, request: { id, ...request } },
      run,
    );
  }

  @Post(':id/release')
  @RequirePermission('pay_withdrawals')
  async release(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return this.act(req, reply, staff, id, 'release', {}, (trx) => this.withdrawals.staffRelease(trx, actorOf(staff), id, meta));
  }

  @Post(':id/approve')
  @RequirePermission('pay_withdrawals')
  async approve(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return this.act(req, reply, staff, id, 'approve', {}, (trx) => this.withdrawals.staffApprove(trx, actorOf(staff), id, meta));
  }

  @Post(':id/pay')
  @RequirePermission('pay_withdrawals')
  async pay(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(withdrawalPaySchema, raw);
    const meta = getRequestMeta(req);
    return this.act(req, reply, staff, id, 'pay', body, (trx) => this.withdrawals.staffMarkPaid(trx, actorOf(staff), id, body.trackingNumber, meta));
  }

  @Post(':id/return')
  @RequirePermission('pay_withdrawals')
  async returnWithdrawal(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(withdrawalReturnSchema, raw);
    const meta = getRequestMeta(req);
    return this.act(req, reply, staff, id, 'return', body, (trx) => this.withdrawals.staffReturn(trx, actorOf(staff), id, body.reason, meta));
  }
}
