import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { uuidv7 } from 'uuidv7';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import {
  BANK_STATEMENT_IMPORT_PORT,
  StatementFormatError,
  type BankStatementImportPort,
  type StatementLine,
} from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { ibanBankCode, maskCounterparty } from '../../common/identifiers.js';
import { PiiCipher } from '../../common/pii-cipher.js';
import { okResult, refusal } from '../../common/results.js';
import { DepositService } from './deposit.service.js';

export type ParsedStatement = { ok: true; lines: StatementLine[] } | { ok: false; result: HandlerResult };

/** Result of storing the lines of a v2 statement: the deposits to re-check, or the first conflicting line. */
export type StoredLines = { ok: true; candidateDepositIds: string[] } | { ok: false; line: number; message: string };

/**
 * Bank-statement lines (brief §10). Rows are unique per (company account, tracking number). The
 * Phase 2 import (credit lines of the customer-funds account) skips a row the bank already
 * reported; a v2 statement (P5-20) owns its lines and adopts an identical row imported earlier.
 * Deposit matching runs after the commit.
 */
@Injectable()
export class StatementImportService {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
    @Inject(DepositService) private readonly deposits: DepositService,
    @Inject(BANK_STATEMENT_IMPORT_PORT) private readonly parser: BankStatementImportPort,
  ) {}

  parse(csv: string): ParsedStatement {
    try {
      return { ok: true, lines: this.parser.parse(csv) };
    } catch (err) {
      const message = err instanceof StatementFormatError ? err.message : 'Statement could not be parsed';
      return { ok: false, result: refusal(400, ErrorCode.STATEMENT_INVALID, message) };
    }
  }

  async importCsv(trx: Db, staffId: string, csv: string, meta: RequestMeta): Promise<HandlerResult> {
    const parsed = this.parse(csv);
    if (!parsed.ok) {
      return parsed.result;
    }
    const debit = parsed.lines.findIndex((l) => l.direction !== 'CREDIT');
    if (debit >= 0) {
      return refusal(400, ErrorCode.STATEMENT_INVALID, `Statement line ${debit + 2}: debit lines belong in a full statement (/v1/staff/bank-statements)`);
    }
    const accounts = await trx
      .selectFrom('company_receiving_accounts')
      .select(['iban', 'bank_code'])
      .where('active', '=', true)
      .execute();
    const known = new Map(accounts.map((a) => [a.iban, a.bank_code]));
    const unknownIban = parsed.lines.findIndex((l) => !known.has(l.companyIban));
    if (unknownIban >= 0) {
      return refusal(400, ErrorCode.STATEMENT_INVALID, `Statement line ${unknownIban + 2}: company_iban is not a receiving account`);
    }

    const importId = uuidv7();
    let inserted = 0;
    let duplicates = 0;
    const keys: Array<{ bankCode: string; trackingNumber: string }> = [];
    for (const line of parsed.lines) {
      const id = await this.insertLine(trx, importId, staffId, null, line);
      if (id) {
        inserted += 1;
        keys.push({ bankCode: ibanBankCode(line.companyIban), trackingNumber: line.trackingNumber });
      } else {
        duplicates += 1;
      }
    }
    const ids = await this.candidateDeposits(trx, keys);

    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'bank_statement.imported',
        entityType: 'bank_statement_import',
        entityId: importId,
        after: { lines: parsed.lines.length, inserted, duplicates, candidates: ids.length },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(201, { importId, lines: parsed.lines.length, inserted, duplicates, candidateDepositIds: ids }, () => this.recheckDeposits(ids));
  }

  /**
   * Stores the lines of a v2 statement (P5-20) under `statementId`. A line already imported by the
   * Phase 2 deposit import is adopted when it is the same movement; any other existing row with that
   * account and tracking number is a conflict, and the caller refuses the whole statement.
   */
  async storeStatementLines(trx: Db, staffId: string, statementId: string, lines: readonly StatementLine[]): Promise<StoredLines> {
    const keys: Array<{ bankCode: string; trackingNumber: string }> = [];
    for (const [index, line] of lines.entries()) {
      const id = await this.insertLine(trx, statementId, staffId, statementId, line);
      if (!id) {
        const existing = await trx
          .selectFrom('bank_statement_rows')
          .select(['id', 'statement_id', 'direction', 'amount_irr', 'occurred_at'])
          .where('company_iban', '=', line.companyIban)
          .where('tracking_number', '=', line.trackingNumber)
          .forUpdate()
          .executeTakeFirstOrThrow();
        const same =
          existing.statement_id === null &&
          existing.direction === line.direction &&
          existing.amount_irr === line.amountIrr &&
          existing.occurred_at.getTime() === line.occurredAt.getTime();
        if (!same) {
          return { ok: false, line: index + 2, message: 'this account already has a different line with this tracking number' };
        }
        await trx.updateTable('bank_statement_rows').set({ statement_id: statementId }).where('id', '=', existing.id).execute();
      }
      if (line.direction === 'CREDIT') keys.push({ bankCode: ibanBankCode(line.companyIban), trackingNumber: line.trackingNumber });
    }
    return { ok: true, candidateDepositIds: await this.candidateDeposits(trx, keys) };
  }

  /** Re-run the automatic deposit checks (outside any transaction: the card inquiry is external). */
  async recheckDeposits(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      await this.deposits.runChecks(id);
    }
  }

  private async insertLine(trx: Db, importId: string, staffId: string, statementId: string | null, line: StatementLine): Promise<string | null> {
    const row = await trx
      .insertInto('bank_statement_rows')
      .values({
        import_id: importId,
        statement_id: statementId,
        direction: line.direction,
        bank_code: ibanBankCode(line.companyIban),
        tracking_number: line.trackingNumber,
        amount_irr: line.amountIrr,
        occurred_at: line.occurredAt,
        counterparty_enc: this.pii.encrypt(line.counterpartyRef),
        counterparty_index: this.pii.blindIndex('bank_number', line.counterpartyRef),
        counterparty_masked: maskCounterparty(line.counterpartyRef),
        company_iban: line.companyIban,
        imported_by: staffId,
      })
      .onConflict((oc) => oc.constraint('bank_statement_rows_account_tracking_uq').doNothing())
      .returning('id')
      .executeTakeFirst();
    return row?.id ?? null;
  }

  private async candidateDeposits(trx: Db, keys: ReadonlyArray<{ bankCode: string; trackingNumber: string }>): Promise<string[]> {
    if (keys.length === 0) return [];
    const rows = await trx
      .selectFrom('deposits')
      .select('id')
      .where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT'])
      .where((eb) => eb.or(keys.map((k) => eb.and([eb('bank_code', '=', k.bankCode), eb('tracking_number', '=', k.trackingNumber)]))))
      .execute();
    return rows.map((r) => r.id);
  }
}
