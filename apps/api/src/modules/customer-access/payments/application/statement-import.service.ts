import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { sql } from 'kysely';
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
import type { BankFileCredit } from '../domain/bank-file-mapping.js';
import { DepositService } from './deposit.service.js';

export type ParsedStatement = { ok: true; lines: StatementLine[] } | { ok: false; result: HandlerResult };

export interface CreditConflict {
  trackingNumber: string;
  fileIrr: string;
  recordedIrr: string;
  /** The recorded line was typed by hand. */
  manual: boolean;
}

export interface StoredCredits {
  importId: string;
  inserted: number;
  alreadyKnown: number;
  confirmedManual: number;
  conflicts: CreditConflict[];
  candidateDepositIds: string[];
}

const INSERT_CHUNK = 500;
const RECHECK_PARALLEL = 4;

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
  private readonly logger = new Logger('StatementImport');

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
          .select(['id', 'statement_id', 'direction', 'amount_irr', 'occurred_at', 'source', 'confirmed_at'])
          .where('company_iban', '=', line.companyIban)
          .where('tracking_number', '=', line.trackingNumber)
          .forUpdate()
          .executeTakeFirstOrThrow();
        const same =
          existing.statement_id === null &&
          existing.direction === line.direction &&
          existing.amount_irr === line.amountIrr &&
          // a person typing from the bank's website may round the time; the figures must be equal
          (existing.source === 'MANUAL' || existing.occurred_at.getTime() === line.occurredAt.getTime());
        if (!same) {
          return { ok: false, line: index + 2, message: 'this account already has a different line with this tracking number' };
        }
        await trx.updateTable('bank_statement_rows').set({ statement_id: statementId }).where('id', '=', existing.id).execute();
        if (existing.source === 'MANUAL' && existing.confirmed_at === null) await this.confirmManual(trx, statementId, [existing.id]);
      }
      if (line.direction === 'CREDIT') keys.push({ bankCode: ibanBankCode(line.companyIban), trackingNumber: line.trackingNumber });
    }
    return { ok: true, candidateDepositIds: await this.candidateDeposits(trx, keys) };
  }

  /**
   * Stores the credits of a bank file. A line already known with the same amount is skipped (and
   * confirms a hand-recorded one); one known with another amount, or repeated inside the file, is
   * reported for a person to look at and never overwrites anything.
   */
  async storeCredits(trx: Db, staffId: string, companyIban: string, credits: readonly BankFileCredit[]): Promise<StoredCredits> {
    const importId = uuidv7();
    const conflicts: CreditConflict[] = [];
    const unique = new Map<string, BankFileCredit>();
    for (const c of credits) {
      const first = unique.get(c.trackingNumber);
      if (first) conflicts.push({ trackingNumber: c.trackingNumber, fileIrr: c.amountIrr.toString(), recordedIrr: first.amountIrr.toString(), manual: false });
      else unique.set(c.trackingNumber, c);
    }
    const lines = [...unique.values()];
    let inserted = 0;
    let alreadyKnown = 0;
    const confirm: string[] = [];
    for (let i = 0; i < lines.length; i += INSERT_CHUNK) {
      const chunk = lines.slice(i, i + INSERT_CHUNK);
      const added = await trx
        .insertInto('bank_statement_rows')
        .values(chunk.map((c) => this.rowOf(importId, staffId, null, { trackingNumber: c.trackingNumber, direction: 'CREDIT', amountIrr: c.amountIrr, occurredAt: c.occurredAt, counterpartyRef: c.payerRef, companyIban })))
        .onConflict((oc) => oc.constraint('bank_statement_rows_account_tracking_uq').doNothing())
        .returning('tracking_number')
        .execute();
      inserted += added.length;
      if (added.length === chunk.length) continue;
      const fresh = new Set(added.map((r) => r.tracking_number));
      const known = chunk.filter((c) => !fresh.has(c.trackingNumber));
      const existing = await trx
        .selectFrom('bank_statement_rows')
        .select(['id', 'tracking_number', 'amount_irr', 'direction', 'source', 'confirmed_at'])
        .where('company_iban', '=', companyIban)
        .where('tracking_number', 'in', known.map((c) => c.trackingNumber))
        .execute();
      const byNumber = new Map(existing.map((r) => [r.tracking_number, r]));
      for (const c of known) {
        const r = byNumber.get(c.trackingNumber)!;
        if (r.amount_irr !== c.amountIrr || r.direction !== 'CREDIT') {
          conflicts.push({ trackingNumber: c.trackingNumber, fileIrr: c.amountIrr.toString(), recordedIrr: r.amount_irr.toString(), manual: r.source === 'MANUAL' });
        } else {
          alreadyKnown += 1;
          if (r.source === 'MANUAL' && r.confirmed_at === null) confirm.push(r.id);
        }
      }
    }
    if (confirm.length > 0) await this.confirmManual(trx, importId, confirm);
    const bankCode = ibanBankCode(companyIban);
    const candidateDepositIds = await this.candidateDeposits(trx, lines.map((c) => ({ bankCode, trackingNumber: c.trackingNumber })));
    return { importId, inserted, alreadyKnown, confirmedManual: confirm.length, conflicts, candidateDepositIds };
  }

  private async confirmManual(trx: Db, importId: string, ids: readonly string[]): Promise<void> {
    await trx
      .updateTable('bank_statement_rows')
      .set({ confirmed_import_id: importId, confirmed_at: sql<Date>`now()` })
      .where('id', 'in', [...ids])
      .where('confirmed_at', 'is', null)
      .execute();
  }

  /**
   * Re-run the automatic deposit checks (outside any transaction: the card inquiry is external). A
   * few at a time, and one that fails does not stop the others: staff can recheck it.
   */
  async recheckDeposits(ids: readonly string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += RECHECK_PARALLEL) {
      const done = await Promise.allSettled(ids.slice(i, i + RECHECK_PARALLEL).map((id) => this.deposits.runChecks(id)));
      const failed = done.filter((r) => r.status === 'rejected').length;
      if (failed > 0) this.logger.warn(`${failed} deposit check(s) failed after a statement import`);
    }
  }

  /** One line typed by a person from the bank's website or app. Null when the number is already recorded. */
  insertManualLine(trx: Db, staffId: string, line: StatementLine): Promise<string | null> {
    return this.insertLine(trx, uuidv7(), staffId, null, line, 'MANUAL');
  }

  /**
   * The lines of a statement recorded by hand (P6-63): lines already on file join it, the others are
   * inserted. Answers the open receipts that claim a new line, or the first number already in use.
   */
  async storeHandLines(trx: Db, staffId: string, statementId: string, adopt: readonly string[], lines: readonly StatementLine[]): Promise<{ ok: true; ids: string[]; candidateDepositIds: string[] } | { ok: false; trackingNumber: string }> {
    if (adopt.length > 0) await trx.updateTable('bank_statement_rows').set({ statement_id: statementId }).where('id', 'in', [...adopt]).execute();
    const ids: string[] = [];
    for (const line of lines) {
      const id = await this.insertLine(trx, statementId, staffId, statementId, line, 'MANUAL');
      if (!id) return { ok: false, trackingNumber: line.trackingNumber };
      ids.push(id);
    }
    const credits = lines.filter((l) => l.direction === 'CREDIT').map((l) => ({ bankCode: ibanBankCode(l.companyIban), trackingNumber: l.trackingNumber }));
    return { ok: true, ids, candidateDepositIds: await this.candidateDeposits(trx, credits) };
  }

  private rowOf(importId: string, staffId: string, statementId: string | null, line: StatementLine) {
    const ref = line.counterpartyRef;
    return {
      import_id: importId,
      statement_id: statementId,
      direction: line.direction,
      bank_code: ibanBankCode(line.companyIban),
      tracking_number: line.trackingNumber,
      amount_irr: line.amountIrr,
      occurred_at: line.occurredAt,
      counterparty_enc: ref === null ? null : this.pii.encrypt(ref),
      counterparty_index: ref === null ? null : this.pii.blindIndex('bank_number', ref),
      counterparty_masked: ref === null ? null : maskCounterparty(ref),
      company_iban: line.companyIban,
      imported_by: staffId,
    };
  }

  private async insertLine(trx: Db, importId: string, staffId: string, statementId: string | null, line: StatementLine, source: 'FILE' | 'MANUAL' = 'FILE'): Promise<string | null> {
    const row = await trx
      .insertInto('bank_statement_rows')
      .values({ ...this.rowOf(importId, staffId, statementId, line), source })
      .onConflict((oc) => oc.constraint('bank_statement_rows_account_tracking_uq').doNothing())
      .returning('id')
      .executeTakeFirst();
    return row?.id ?? null;
  }

  /** Open receipts that claim one of these lines (one array parameter per bank, so any file size works). */
  private async candidateDeposits(trx: Db, keys: ReadonlyArray<{ bankCode: string; trackingNumber: string }>): Promise<string[]> {
    const byBank = new Map<string, string[]>();
    for (const k of keys) {
      const list = byBank.get(k.bankCode);
      if (list) list.push(k.trackingNumber);
      else byBank.set(k.bankCode, [k.trackingNumber]);
    }
    const ids: string[] = [];
    for (const [bankCode, numbers] of byBank) {
      const rows = await trx
        .selectFrom('deposits')
        .select('id')
        .where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT'])
        .where('bank_code', '=', bankCode)
        .where(sql<boolean>`tracking_number = ANY (${numbers}::text[])`)
        .execute();
      ids.push(...rows.map((r) => r.id));
    }
    return ids;
  }
}
