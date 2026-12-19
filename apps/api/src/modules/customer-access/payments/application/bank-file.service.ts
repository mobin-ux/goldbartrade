import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { BANK_FILE_MAX_BYTES, ErrorCode, bankFileMappingSchema, type BankFileMapping, type BankFilePreview, type BankFileRead } from '@sharghi/contracts';
import { sql } from 'kysely';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { BankFileError, readBankFile, type BankFileTable } from '../../../platform/adapters/bank-file/table.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { maskCounterparty } from '../../common/identifiers.js';
import { okResult, refusal } from '../../common/results.js';
import { readBankCredits, suggestMapping, type BankFileReading } from '../domain/bank-file-mapping.js';
import { StatementImportService } from './statement-import.service.js';

const PREVIEW_ROWS = 30;
const SAMPLE_LINES = 5;

export interface OpenedBankFile {
  sha256: string;
  table: BankFileTable;
}

/**
 * The bank's own export (P6-53): Excel, CSV or an HTML table, read with the columns staff choose
 * once per receiving account. Only credits are stored, as evidence for receipts; matching then
 * works exactly as for any other statement line.
 */
@Injectable()
export class BankFileService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(StatementImportService) private readonly statements: StatementImportService,
  ) {}

  /** Decodes and reads the upload (no database work; runs before any transaction). */
  open(dataBase64: string): OpenedBankFile {
    const bytes = new Uint8Array(Buffer.from(dataBase64, 'base64'));
    if (bytes.length > BANK_FILE_MAX_BYTES) throw new ApiException(400, ErrorCode.UPLOAD_REJECTED, 'The file is too large');
    try {
      return { sha256: createHash('sha256').update(bytes).digest('hex'), table: readBankFile(bytes) };
    } catch (err) {
      if (err instanceof BankFileError) throw new ApiException(400, ErrorCode.UPLOAD_REJECTED, err.message, { problem: err.problem });
      throw new ApiException(400, ErrorCode.UPLOAD_REJECTED, 'The file cannot be read', { problem: 'UNSUPPORTED' });
    }
  }

  /** How the file reads with a mapping: the one given, else the account's last one, else a guess. */
  async preview(body: BankFileRead): Promise<BankFilePreview> {
    const account = await this.account(this.db, body.receivingAccountId);
    if (!account) throw new ApiException(422, ErrorCode.VALIDATION, 'Unknown receiving account');
    const { table } = this.open(body.dataBase64);
    const now = new Date();
    let mapping: BankFileMapping | null = body.mapping ?? null;
    let mappingSource: BankFilePreview['mappingSource'] = body.mapping ? 'GIVEN' : null;
    let reading: BankFileReading | null = mapping && readBankCredits(table.rows, mapping, now);
    if (!mapping) {
      const saved = await this.savedMapping(account.id);
      const savedReading = saved && readBankCredits(table.rows, saved, now);
      if (saved && savedReading?.ok) [mapping, mappingSource, reading] = [saved, 'SAVED', savedReading];
      else {
        mapping = suggestMapping(table.rows);
        mappingSource = mapping ? 'SUGGESTED' : null;
        reading = mapping && readBankCredits(table.rows, mapping, now);
      }
    }
    return {
      format: table.format,
      rowCount: table.rows.length,
      columnCount: table.rows[0]!.length,
      rows: table.rows.slice(0, PREVIEW_ROWS),
      mapping,
      mappingSource,
      result: !reading
        ? null
        : !reading.ok
          ? { ok: false, row: reading.row, problem: reading.problem, text: reading.text }
          : {
              ok: true,
              credits: reading.credits.length,
              totalIrr: reading.credits.reduce((sum, c) => sum + c.amountIrr, 0n).toString(),
              skipped: reading.skipped,
              sample: reading.credits.slice(0, SAMPLE_LINES).map((c) => ({
                row: c.row,
                occurredAt: c.occurredAt.toISOString(),
                trackingNumber: c.trackingNumber,
                amountIrr: c.amountIrr.toString(),
                payerMasked: c.payerRef === null ? null : maskCounterparty(c.payerRef),
              })),
            },
    };
  }

  async import(trx: Db, staffId: string, receivingAccountId: string, mapping: BankFileMapping, file: OpenedBankFile, meta: RequestMeta): Promise<HandlerResult> {
    const account = await this.account(trx, receivingAccountId);
    if (!account) return refusal(422, ErrorCode.VALIDATION, 'Unknown receiving account');
    const reading = readBankCredits(file.table.rows, mapping, new Date());
    if (!reading.ok) return refusal(400, ErrorCode.STATEMENT_INVALID, `Row ${reading.row}: ${reading.problem}`);
    const stored = await this.statements.storeCredits(trx, staffId, account.iban, reading.credits);
    const skipped = reading.skipped.debits + reading.skipped.noTracking + reading.skipped.other;
    await trx
      .insertInto('bank_file_imports')
      .values({
        id: stored.importId,
        receiving_account_id: account.id,
        file_sha256: file.sha256,
        file_format: file.table.format,
        mapping_json: JSON.stringify(mapping),
        credit_lines: reading.credits.length,
        inserted: stored.inserted,
        already_known: stored.alreadyKnown,
        conflicts: stored.conflicts.length,
        skipped,
        imported_by: staffId,
      })
      .execute();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'bank_statement.file_imported',
        entityType: 'bank_statement_import',
        entityId: stored.importId,
        after: {
          sha256: file.sha256,
          credits: reading.credits.length,
          inserted: stored.inserted,
          alreadyKnown: stored.alreadyKnown,
          confirmedManual: stored.confirmedManual,
          conflicts: stored.conflicts.map((c) => c.trackingNumber).slice(0, 50),
          candidates: stored.candidateDepositIds.length,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(
      201,
      {
        importId: stored.importId,
        credits: reading.credits.length,
        inserted: stored.inserted,
        alreadyKnown: stored.alreadyKnown,
        confirmedManual: stored.confirmedManual,
        conflicts: stored.conflicts.map((c) => ({ ...c })),
        skipped: { ...reading.skipped },
        receiptsFound: stored.candidateDepositIds.length,
      },
      () => this.statements.recheckDeposits(stored.candidateDepositIds),
    );
  }

  private account(db: Db, id: string): Promise<{ id: string; iban: string } | undefined> {
    return db.selectFrom('company_receiving_accounts').select(['id', 'iban']).where('id', '=', id).where('active', '=', true).executeTakeFirst();
  }

  private async savedMapping(accountId: string): Promise<BankFileMapping | null> {
    const row = await this.db
      .selectFrom('bank_file_imports')
      .select('mapping_json')
      .where('receiving_account_id', '=', accountId)
      .orderBy(sql`created_at`, 'desc')
      .limit(1)
      .executeTakeFirst();
    const parsed = bankFileMappingSchema.safeParse(row?.mapping_json);
    return parsed.success ? parsed.data : null;
  }
}
