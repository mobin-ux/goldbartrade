import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type DepositBankLine, type DepositBankLines } from '@sharghi/contracts';
import { sql } from 'kysely';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { mapDomainErrors, okResult, refusal } from '../../common/results.js';
import { DepositService, depositView } from './deposit.service.js';
import { StatementImportService } from './statement-import.service.js';

const FUTURE_SLACK_MS = 10 * 60_000;

/**
 * Confirming one receipt by hand (P6-54), for when there is no bank file yet or the customer
 * mistyped the number: a person points at a line already on file, or types the line as mobile
 * banking shows it. That only fills in the evidence, with their name on it: the figures must equal
 * the receipt, and the credit is still a separate approval (who may give it: P6-55).
 */
@Injectable()
export class BankLineService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DepositService) private readonly deposits: DepositService,
    @Inject(StatementImportService) private readonly statements: StatementImportService,
  ) {}

  /** Free credits of the account the customer paid into: the same amount, or the same number. */
  async candidates(depositId: string): Promise<DepositBankLines> {
    const d = await this.db
      .selectFrom('deposits as d')
      .innerJoin('company_receiving_accounts as a', 'a.id', 'd.receiving_account_id')
      .select(['d.amount_irr', 'd.tracking_number', 'd.paid_at', 'a.iban'])
      .where('d.id', '=', depositId)
      .executeTakeFirst();
    if (!d) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Deposit not found');
    const rows = await this.db
      .selectFrom('bank_statement_rows')
      .select(['id', 'occurred_at', 'tracking_number', 'amount_irr', 'counterparty_masked', 'source'])
      .where('company_iban', '=', d.iban)
      .where('direction', '=', 'CREDIT')
      .where('matched_deposit_id', 'is', null)
      .where('matched_kind', 'is', null)
      .where((eb) => eb.or([eb('amount_irr', '=', d.amount_irr), eb('tracking_number', '=', d.tracking_number)]))
      .orderBy(sql`abs(extract(epoch FROM occurred_at - ${d.paid_at}::timestamptz))`)
      .limit(20)
      .execute();
    return {
      lines: rows.map((r) => ({
        id: r.id,
        occurredAt: r.occurred_at.toISOString(),
        trackingNumber: r.tracking_number,
        amountIrr: r.amount_irr.toString(),
        payerMasked: r.counterparty_masked,
        source: r.source,
        sameAmount: r.amount_irr === d.amount_irr,
      })),
    };
  }

  async record(trx: Db, staffId: string, depositId: string, body: DepositBankLine, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const d = await this.deposits.lock(trx, depositId);
      if (!d) return refusal(404, ErrorCode.NOT_FOUND, 'Deposit not found');
      if (d.state !== 'AWAITING_STATEMENT' || d.statement_check === 'MATCHED') {
        return refusal(409, ErrorCode.ILLEGAL_STATE, d.statement_check === 'MATCHED' ? 'A bank line is already linked' : `Deposit is ${d.state}`);
      }
      const account = await trx.selectFrom('company_receiving_accounts').select('iban').where('id', '=', d.receiving_account_id).executeTakeFirstOrThrow();
      const mismatch = async (shownIrr: bigint): Promise<HandlerResult> => {
        await this.audit.append(
          {
            actorType: 'staff',
            actorId: staffId,
            action: 'deposit.bank_line_mismatch',
            entityType: 'deposit',
            entityId: d.id,
            after: { receiptIrr: d.amount_irr.toString(), bankIrr: shownIrr.toString() },
            ip: meta.ip,
            userAgent: meta.userAgent,
          },
          trx,
        );
        return refusal(422, ErrorCode.BANK_LINE_MISMATCH, 'The amount in the bank differs from the receipt');
      };

      if (body.kind === 'TYPED') {
        if (BigInt(body.amountIrr) !== d.amount_irr) return mismatch(BigInt(body.amountIrr));
        if (Date.parse(body.occurredAt) > Date.now() + FUTURE_SLACK_MS) return refusal(400, ErrorCode.VALIDATION, 'The time is in the future');
        if (await this.claimedByAnother(trx, d.bank_code, body.trackingNumber, d.id)) return this.claimed();
        if (await this.dayRecorded(trx, account.iban, new Date(body.occurredAt), body.trackingNumber)) {
          return refusal(409, ErrorCode.BANK_DAY_RECORDED, 'The bank balance of that day is already recorded: pick the line from the list, or correct the time');
        }
        await this.statements.insertManualLine(trx, staffId, {
          trackingNumber: body.trackingNumber,
          direction: 'CREDIT',
          amountIrr: d.amount_irr,
          occurredAt: new Date(body.occurredAt),
          counterpartyRef: body.payerRef ?? null,
          companyIban: account.iban,
        });
      }
      // A typed number the bank already reported is that line: use it, never a second copy.
      const line = await trx
        .selectFrom('bank_statement_rows')
        .select(['id', 'amount_irr', 'direction', 'tracking_number', 'matched_deposit_id', 'matched_kind', 'source'])
        .where('company_iban', '=', account.iban)
        .where((eb) => (body.kind === 'EXISTING' ? eb('id', '=', body.lineId) : eb('tracking_number', '=', body.trackingNumber)))
        .forUpdate()
        .executeTakeFirst();
      if (!line || line.direction !== 'CREDIT') return refusal(404, ErrorCode.NOT_FOUND, 'Bank line not found');
      if (line.matched_deposit_id !== null || line.matched_kind !== null) return refusal(409, ErrorCode.BANK_LINE_TAKEN, 'This bank line already belongs to another movement');
      if (line.amount_irr !== d.amount_irr) return mismatch(line.amount_irr);
      if (await this.claimedByAnother(trx, d.bank_code, line.tracking_number, d.id)) return this.claimed();

      const linked = await this.deposits.linkLine(trx, d, line.id, staffId);
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: staffId,
          action: 'deposit.bank_line_recorded',
          entityType: 'deposit',
          entityId: d.id,
          after: { statementRowId: line.id, source: line.source, how: body.kind, sameTracking: line.tracking_number === d.tracking_number },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      // the paying card on the line may be someone else's: the ownership check runs again
      return okResult(200, { deposit: depositView(linked, null) }, () => this.deposits.runChecks(d.id));
    });
  }

  /**
   * A recorded statement holds every movement of its period, to the Rial (P6-63): a line it does not
   * have was not in the bank then, or stands there under another number. Same lock as recording one.
   */
  private async dayRecorded(trx: Db, iban: string, at: Date, trackingNumber: string): Promise<boolean> {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${'bank_statements:' + iban}))`.execute(trx);
    const { rows } = await sql<{ recorded: boolean }>`
      SELECT EXISTS (SELECT 1 FROM bank_statements WHERE company_iban = ${iban} AND period_from <= ${at} AND period_to > ${at})
         AND NOT EXISTS (SELECT 1 FROM bank_statement_rows WHERE company_iban = ${iban} AND tracking_number = ${trackingNumber}) AS recorded`.execute(trx);
    return rows[0]!.recorded;
  }

  /** Another receipt that still counts claims this number: a person must look at that one first. */
  private async claimedByAnother(trx: Db, bankCode: string, trackingNumber: string, depositId: string): Promise<boolean> {
    const other = await trx
      .selectFrom('deposits')
      .select('id')
      .where('bank_code', '=', bankCode)
      .where('tracking_number', '=', trackingNumber)
      .where('id', '<>', depositId)
      .where(sql<boolean>`(state <> 'REJECTED' OR reject_reason IN ('CARD_OWNER_MISMATCH', 'DUPLICATE_TRACKING'))`)
      .limit(1)
      .executeTakeFirst();
    return other !== undefined;
  }

  private claimed(): HandlerResult {
    return refusal(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'Another receipt already uses this tracking number');
  }
}
