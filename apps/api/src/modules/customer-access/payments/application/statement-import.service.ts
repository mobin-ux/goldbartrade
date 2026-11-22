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

/**
 * Bank-statement import (brief §10). Rows are unique per (bank_code, tracking_number); a row the
 * bank already reported is skipped, never duplicated. Matching to deposits runs after the commit.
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
      const bankCode = ibanBankCode(line.companyIban);
      const row = await trx
        .insertInto('bank_statement_rows')
        .values({
          import_id: importId,
          bank_code: bankCode,
          tracking_number: line.trackingNumber,
          amount_irr: line.amountIrr,
          occurred_at: line.occurredAt,
          counterparty_enc: this.pii.encrypt(line.counterpartyRef),
          counterparty_index: this.pii.blindIndex('bank_number', line.counterpartyRef),
          counterparty_masked: maskCounterparty(line.counterpartyRef),
          company_iban: line.companyIban,
          imported_by: staffId,
        })
        .onConflict((oc) => oc.constraint('bank_statement_rows_tracking_uq').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (row) {
        inserted += 1;
        keys.push({ bankCode, trackingNumber: line.trackingNumber });
      } else {
        duplicates += 1;
      }
    }

    const candidates =
      keys.length === 0
        ? []
        : await trx
            .selectFrom('deposits')
            .select('id')
            .where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT'])
            .where((eb) =>
              eb.or(keys.map((k) => eb.and([eb('bank_code', '=', k.bankCode), eb('tracking_number', '=', k.trackingNumber)]))),
            )
            .execute();

    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'bank_statement.imported',
        entityType: 'bank_statement_import',
        entityId: importId,
        after: { lines: parsed.lines.length, inserted, duplicates, candidates: candidates.length },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    const ids = candidates.map((c) => c.id);
    return okResult(
      201,
      { importId, lines: parsed.lines.length, inserted, duplicates, candidateDepositIds: ids },
      async () => {
        for (const id of ids) {
          await this.deposits.runChecks(id);
        }
      },
    );
  }
}
