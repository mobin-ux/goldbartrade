import type { BankFileImportResult, BankFileMapping, BankFilePreview, DepositBankLines, StaffDepositList, StaffDepositRow } from '@sharghi/contracts';
import { bankFileImportResultSchema, bankFilePreviewSchema, depositBankLinesSchema, staffDepositListSchema } from '@sharghi/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { card, nationalId } from '../../../test-support/test-identifiers.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { FakeCardIbanInquiryAdapter, FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { CARD_IBAN_INQUIRY_PORT, SMS_PORT } from '../../platform/adapters/ports.js';
import { xlsx } from '../../../test-support/xlsx-fixture.js';

/**
 * Confirming receipts without a bank API (P6-53 to P6-61): the bank's own Excel file, a line typed
 * by hand, the second person, and a corrected receipt. Real PostgreSQL, full AppModule.
 */
const ctx: TestDb | null = await setupTestDb();
const PAID_AT = '2026-12-01T08:30:00Z'; // 1405/09/10 12:00 Tehran

describe.skipIf(ctx === null)('receipts confirmed from bank files and by hand (PostgreSQL)', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let cards: FakeCardIbanInquiryAdapter;
  let ledger: LedgerService;
  let accountId: string;
  let companyIban: string;
  let fin1: { cookie: string; id: string };
  let fin2: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let seq = 0;

  interface Customer {
    id: string;
    cookie: string;
    cardId: string;
    cardNumber: string;
  }

  async function onboard(): Promise<Customer> {
    seq += 1;
    const mobile = `+98912811${String(seq).padStart(4, '0')}`;
    await t.request('POST', '/v1/auth/otp/request', { body: { mobile } });
    const code = [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    const cookie = verify.cookie!;
    expect((await t.request('POST', '/v1/kyc/l1', { cookie, body: { nationalId: nationalId(5_000 + seq * 31), birthDate: '1370/01/15' } })).status).toBe(201);
    const cardNumber = card(700 + seq);
    const added = await t.request('POST', '/v1/bank-accounts', { cookie, body: { kind: 'CARD', number: cardNumber } });
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    return { id: (verify.json['customer'] as { id: string }).id, cookie, cardId: (added.json['instrument'] as { id: string }).id, cardNumber };
  }

  const submit = (c: Customer, amountToman: string, trackingNumber: string) =>
    t.request('POST', '/v1/deposits', { cookie: c.cookie, body: { amountToman, sourceCardId: c.cardId, receivingAccountId: accountId, trackingNumber, paidAt: PAID_AT } });

  async function deposit(c: Customer, amountToman: string, trackingNumber: string): Promise<string> {
    const res = await submit(c, amountToman, trackingNumber);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return (res.json['deposit'] as { id: string }).id;
  }

  async function staffRow(id: string, group = 'pending'): Promise<StaffDepositRow> {
    const res = await t.request('GET', `/v1/staff/deposits?group=${group}`, { cookie: gm.cookie });
    const list: StaffDepositList = staffDepositListSchema.parse(res.json);
    return list.deposits.find((d) => d.id === id)!;
  }

  const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
  const HEAD = ['ردیف', 'تاریخ', 'ساعت', 'شماره پیگیری', 'بدهکار', 'بستانکار', 'کارت مبدا'];
  /** One row as this bank writes it: Jalali date, time apart, thousands separators, Persian digits. */
  const line = (tracking: string | number, irr: bigint, payer = ''): Array<string | number> => ['۱', '۱۴۰۵/۰۹/۱۰', '12:01:07', tracking, '0', irr.toLocaleString('en-US'), payer];
  const file = (...rows: Array<Array<string | number>>): string => base64(xlsx([['صورت‌حساب'], HEAD, ...rows]));
  const MAPPING: BankFileMapping = { firstRow: 2, dateColumn: 1, timeColumn: 2, trackingColumn: 3, amountColumn: 5, directionColumn: null, payerColumn: 6, currency: 'IRR' };

  const importFile = (dataBase64: string, cookie = fin1.cookie, mapping = MAPPING, key?: string) =>
    t.request('POST', '/v1/staff/deposits/bank-file/import', { cookie, body: { receivingAccountId: accountId, dataBase64, mapping }, ...(key ? { key } : {}) });
  const approve = (id: string, cookie: string) => t.request('POST', `/v1/staff/deposits/${id}/approve`, { cookie, body: {} });
  const reject = (id: string, reason: string) => t.request('POST', `/v1/staff/deposits/${id}/reject`, { cookie: fin1.cookie, body: { reason } });
  const typed = (id: string, cookie: string, over: Record<string, string> = {}) =>
    t.request('POST', `/v1/staff/deposits/${id}/bank-line`, { cookie, body: { kind: 'TYPED', trackingNumber: 'X', amountIrr: '1', occurredAt: PAID_AT, ...over } });
  async function available(c: Customer): Promise<string> {
    const w = await t.request('GET', '/v1/wallet', { cookie: c.cookie });
    return (w.json['wallet'] as { irr: { available: string } }).irr.available;
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    cards = t.app.get<FakeCardIbanInquiryAdapter>(CARD_IBAN_INQUIRY_PORT);
    ledger = t.app.get(LedgerService);
    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(ctx!.db);
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ('security.otp_max_requests_per_hour_per_ip', '1000', 'integer', false)`.execute(ctx!.db);
    const account = await ctx!.db.selectFrom('company_receiving_accounts').select(['id', 'iban']).executeTakeFirstOrThrow();
    accountId = account.id;
    companyIban = account.iban;
    const f = new TradingFixture(t, ctx!.db);
    fin1 = await f.staff('files.fin1', 'FINANCE');
    fin2 = await f.staff('files.fin2', 'FINANCE');
    gm = await f.staff('files.gm', 'GENERAL_MANAGER');
    desk = await f.staff('files.desk', 'DESK');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it("the bank's Excel file: guessed columns, a preview that stores nothing, import, match, approve", async () => {
    const c = await onboard();
    const id = await deposit(c, '2500000', '140509101234');
    const data = file(line(140509101234, 25_000_000n, c.cardNumber), line('NOT-OURS-1', 7_000_000n), ['2', '1405/09/10', '13:00', 'OUT-1', '900', '0', ''], ['', 'جمع', '', '', '900', '32,000,000', '']);

    const read = await t.request('POST', '/v1/staff/deposits/bank-file/read', { cookie: fin1.cookie, body: { receivingAccountId: accountId, dataBase64: data } });
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const preview: BankFilePreview = bankFilePreviewSchema.parse(read.json['preview']);
    expect(preview).toMatchObject({ format: 'XLSX', mapping: MAPPING, mappingSource: 'SUGGESTED', result: { ok: true, credits: 2, totalIrr: '32000000', skipped: { debits: 1, noTracking: 0, other: 1 } } });
    expect(preview.result?.ok && preview.result.sample[0]).toMatchObject({ row: 3, trackingNumber: '140509101234', occurredAt: '2026-12-01T08:31:07.000Z' });
    expect(JSON.stringify(preview.result)).not.toContain(c.cardNumber);
    expect((await ctx!.db.selectFrom('bank_statement_rows').select('id').execute()).length).toBe(0);

    const imported = await importFile(data);
    expect(imported.status, JSON.stringify(imported.json)).toBe(201);
    const result: BankFileImportResult = bankFileImportResultSchema.parse(imported.json);
    expect(result).toMatchObject({ credits: 2, inserted: 2, alreadyKnown: 0, conflicts: [], receiptsFound: 1 });

    expect(await staffRow(id)).toMatchObject({ statementCheck: 'MATCHED', bankLineBy: null, possibleDuplicate: false, statementRow: { source: 'FILE', trackingNumber: '140509101234' } });
    // whoever uploaded the file may approve its receipts (P6-57, the owner's choice)
    expect((await approve(id, fin1.cookie)).status).toBe(200);
    expect(await available(c)).toBe('25000000');

    // the same file again changes nothing; the account now remembers its columns
    expect((await importFile(data)).json).toMatchObject({ inserted: 0, alreadyKnown: 2, receiptsFound: 0 });
    const again = await t.request('POST', '/v1/staff/deposits/bank-file/read', { cookie: fin2.cookie, body: { receivingAccountId: accountId, dataBase64: data } });
    expect((again.json['preview'] as BankFilePreview).mappingSource).toBe('SAVED');
  });

  it('a wrong column, an unreadable file and staff without the permission are refused', async () => {
    const data = file(line('COLUMN-1', 1_000_000n));
    const wrong = await importFile(data, fin1.cookie, { ...MAPPING, amountColumn: 1 });
    expect(wrong.status).toBe(400);
    expect(wrong.json).toMatchObject({ code: 'STATEMENT_INVALID', message: 'Row 3: AMOUNT' });
    const old = await importFile(base64(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1])));
    expect(old.status).toBe(400);
    expect(old.json).toMatchObject({ code: 'UPLOAD_REJECTED', details: { problem: 'BINARY_XLS' } });
    expect((await importFile(data, desk.cookie)).status).toBe(403);
    expect((await ctx!.db.selectFrom('bank_statement_rows').select('id').where('tracking_number', '=', 'COLUMN-1').execute()).length).toBe(0);
  });

  it('a large file is not cut off by the request size limit', async () => {
    const rows = Array.from({ length: 12_000 }, (_, i) => `1405/09/09,BULK-${String(i).padStart(6, '0')},1000,${'x'.repeat(90)}`);
    const data = Buffer.from(['تاریخ,پیگیری,واریز,شرح', ...rows].join('\n'), 'utf8').toString('base64');
    expect(data.length).toBeGreaterThan(1_500_000); // over Fastify's 1 MiB default
    const res = await importFile(data, fin1.cookie, { ...MAPPING, firstRow: 1, dateColumn: 0, timeColumn: null, trackingColumn: 1, amountColumn: 2, payerColumn: null });
    expect(res.status, JSON.stringify(res.json).slice(0, 300)).toBe(201);
    expect(res.json).toMatchObject({ credits: 12_000, inserted: 12_000 });
  }, 60_000);

  it('a hand-typed line must equal the receipt; whoever checked it may approve it (P6-55)', async () => {
    const c = await onboard();
    const id = await deposit(c, '1000000', 'HAND-0001');

    const wrong = await typed(id, fin1.cookie, { trackingNumber: 'HAND-0001', amountIrr: '9990000' });
    expect(wrong.status).toBe(422);
    expect(wrong.json['code']).toBe('BANK_LINE_MISMATCH');
    expect((await typed(id, fin1.cookie, { trackingNumber: 'HAND-0001', amountIrr: '10000000', occurredAt: '2031-01-01T00:00:00Z' })).status).toBe(400);
    expect((await typed(id, desk.cookie, { trackingNumber: 'HAND-0001', amountIrr: '10000000' })).status).toBe(403);
    expect((await ctx!.db.selectFrom('bank_statement_rows').select('id').where('tracking_number', '=', 'HAND-0001').execute()).length).toBe(0);

    const ok = await typed(id, fin1.cookie, { trackingNumber: 'HAND-0001', amountIrr: '10000000', payerRef: c.cardNumber });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect(await staffRow(id)).toMatchObject({ statementCheck: 'MATCHED', bankLineBy: fin1.id, bankLineByName: 'files.fin1', statementRow: { source: 'MANUAL', confirmedByFile: false } });

    // who checked it stays on record
    await expect(sql`UPDATE deposits SET bank_line_by = NULL WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow(/already set/);
    expect((await approve(id, fin1.cookie)).status).toBe(200);
    expect(await available(c)).toBe('10000000');

    // the bank file arrives later: the same payment is confirmed, not credited or stored twice
    const imported = await importFile(file(line('HAND-0001', 10_000_000n)));
    expect(imported.json).toMatchObject({ inserted: 0, alreadyKnown: 1, confirmedManual: 1, conflicts: [] });
    expect((await staffRow(id, 'approved')).statementRow).toMatchObject({ source: 'MANUAL', confirmedByFile: true });
  });

  it('the bank file contradicts a hand-typed line: reported as a conflict, nothing overwritten', async () => {
    const c = await onboard();
    const id = await deposit(c, '500000', 'LIE-0001');
    expect((await typed(id, fin1.cookie, { trackingNumber: 'LIE-0001', amountIrr: '5000000' })).status).toBe(200);
    const imported = await importFile(file(line('LIE-0001', 50_000n), line('REPEAT-1', 1_000n), line('REPEAT-1', 2_000n)));
    expect(imported.json).toMatchObject({
      inserted: 1,
      confirmedManual: 0,
      conflicts: [
        { trackingNumber: 'REPEAT-1', fileIrr: '2000', recordedIrr: '1000', manual: false },
        { trackingNumber: 'LIE-0001', fileIrr: '50000', recordedIrr: '5000000', manual: true },
      ],
    });
    expect((await staffRow(id)).statementRow).toMatchObject({ confirmedByFile: false });
  });

  it('above the cap whoever checked it is one of two different approvers', async () => {
    const c = await onboard();
    const id = await deposit(c, '400000000', 'BIGHAND-1');
    expect((await typed(id, fin1.cookie, { trackingNumber: 'BIGHAND-1', amountIrr: '4000000000' })).status).toBe(200);
    expect((await approve(id, fin1.cookie)).json).toMatchObject({ secondApprovalRequired: true });
    expect((await approve(id, fin1.cookie)).json['code']).toBe('MAKER_CHECKER_VIOLATION');
    expect(await available(c)).toBe('0');
    expect((await approve(id, fin2.cookie)).status).toBe(200);
    expect(await available(c)).toBe('4000000000');
  });

  it('above the cap the uploader is one of the two approvers, never both', async () => {
    const c = await onboard();
    const id = await deposit(c, '400000000', 'BIGFILE-1');
    await importFile(file(line('BIGFILE-1', 4_000_000_000n)));
    expect((await approve(id, fin1.cookie)).json).toMatchObject({ secondApprovalRequired: true });
    expect((await approve(id, fin1.cookie)).json['code']).toBe('MAKER_CHECKER_VIOLATION');
    expect((await approve(id, fin2.cookie)).status).toBe(200);
    expect(await available(c)).toBe('4000000000');
  });

  it('a mistyped number: staff pick the line from the file, and may approve it', async () => {
    const c = await onboard();
    const id = await deposit(c, '3300000', 'MISTYPED-9');
    await importFile(file(line('REAL-0009', 33_000_000n), line('OTHER-0009', 44_000_000n)));
    const found: DepositBankLines = depositBankLinesSchema.parse((await t.request('GET', `/v1/staff/deposits/${id}/bank-lines`, { cookie: fin1.cookie })).json);
    expect(found.lines).toMatchObject([{ trackingNumber: 'REAL-0009', sameAmount: true, source: 'FILE' }]);

    const link = (lineId: string, who = fin1.cookie, target = id) => t.request('POST', `/v1/staff/deposits/${target}/bank-line`, { cookie: who, body: { kind: 'EXISTING', lineId } });
    const other = await ctx!.db.selectFrom('bank_statement_rows').select('id').where('tracking_number', '=', 'OTHER-0009').executeTakeFirstOrThrow();
    expect((await link(other.id)).json['code']).toBe('BANK_LINE_MISMATCH');
    expect((await link(found.lines[0]!.id)).status).toBe(200);
    expect((await approve(id, fin1.cookie)).status).toBe(200);

    // one line, one credit: nobody can use it again
    const greedy = await deposit(await onboard(), '3300000', 'GREEDY-001');
    expect((await link(found.lines[0]!.id, fin1.cookie, greedy)).json['code']).toBe('BANK_LINE_TAKEN');
    expect((await typed(greedy, fin1.cookie, { trackingNumber: 'REAL-0009', amountIrr: '33000000' })).json['code']).toBe('BANK_LINE_TAKEN');
    expect((await typed(greedy, fin1.cookie, { trackingNumber: 'MISTYPED-9', amountIrr: '33000000' })).json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
  });

  it('two people confirming the same receipt at once: one line, one credit', async () => {
    const c = await onboard();
    const id = await deposit(c, '700000', 'RACE-0001');
    const both = await Promise.all([fin1, fin2, gm].map((s) => typed(id, s.cookie, { trackingNumber: 'RACE-0001', amountIrr: '7000000' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const results = await Promise.all([fin1, fin2, gm].map((s) => approve(id, s.cookie)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await available(c)).toBe('7000000');
  });

  it("the payer on the bank's line is someone else: rejected for refund, and the number stays locked", async () => {
    const c = await onboard();
    const id = await deposit(c, '800000', 'THIRD-0001');
    const stranger = card(99_001);
    cards.setOutcome(stranger, 'mismatch');
    const res = await typed(id, fin1.cookie, { trackingNumber: 'THIRD-0001', amountIrr: '8000000', payerRef: stranger });
    expect(res.status).toBe(200);
    expect(await staffRow(id, 'rejected')).toMatchObject({ state: 'REJECTED', rejectReason: 'CARD_OWNER_MISMATCH' });
    expect((await submit(c, '800000', 'THIRD-0001')).json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
  });

  it('a rejected receipt can be corrected; the bank line moves to the new one and keeps its author', async () => {
    const c = await onboard();
    const first = await deposit(c, '600000', 'FIX-0001');
    expect((await typed(first, fin1.cookie, { trackingNumber: 'FIX-0001', amountIrr: '6000000' })).status).toBe(200);
    expect((await reject(first, 'UNREADABLE_IMAGE')).status).toBe(200);

    // the same number again: allowed now, matched with the line already recorded
    const second = await deposit(c, '600000', 'FIX-0001');
    expect(await staffRow(second)).toMatchObject({ statementCheck: 'MATCHED', bankLineBy: fin1.id, statementRow: { source: 'MANUAL' } });
    expect((await submit(c, '600000', 'FIX-0001')).json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
    expect((await approve(second, fin1.cookie)).status).toBe(200);
    expect(await available(c)).toBe('6000000');

    // a line that has paid a customer can never be taken back
    await expect(sql`UPDATE bank_statement_rows SET matched_deposit_id = NULL WHERE tracking_number = 'FIX-0001'`.execute(ctx!.db)).rejects.toThrow(/already set/);
  });

  it('typed by one person, linked by another: the one who linked it may approve', async () => {
    const first = await deposit(await onboard(), '770000', 'RELAY-0001');
    expect((await typed(first, fin1.cookie, { trackingNumber: 'RELAY-0001', amountIrr: '7700000' })).status).toBe(200);
    expect((await reject(first, 'NOT_IN_STATEMENT')).status).toBe(200);
    const second = await deposit(await onboard(), '770000', 'RELAY-0002');
    const found = (await t.request('GET', `/v1/staff/deposits/${second}/bank-lines`, { cookie: fin2.cookie })).json as unknown as DepositBankLines;
    expect(found.lines).toMatchObject([{ trackingNumber: 'RELAY-0001', source: 'MANUAL' }]);
    const linked = await t.request('POST', `/v1/staff/deposits/${second}/bank-line`, { cookie: fin2.cookie, body: { kind: 'EXISTING', lineId: found.lines[0]!.id } });
    expect(linked.status, JSON.stringify(linked.json)).toBe(200);
    expect((await approve(second, fin2.cookie)).status).toBe(200);
  });

  it('warns when the same payment may already be credited under another number', async () => {
    const c = await onboard();
    const first = await deposit(c, '910000', 'APP-NUMBER-1');
    await typed(first, fin1.cookie, { trackingNumber: 'APP-NUMBER-1', amountIrr: '9100000' });
    expect((await approve(first, fin2.cookie)).status).toBe(200);
    const second = await deposit(c, '910000', 'FILE-NUMBER-1');
    await importFile(file(line('FILE-NUMBER-1', 9_100_000n)));
    expect(await staffRow(second)).toMatchObject({ statementCheck: 'MATCHED', possibleDuplicate: true });

    // the same round amount from someone else hours later is an ordinary payment, not a duplicate
    const other = await deposit(await onboard(), '910000', 'LATER-0001');
    expect((await typed(other, fin1.cookie, { trackingNumber: 'LATER-0001', amountIrr: '9100000', occurredAt: new Date(Date.parse(PAID_AT) - 3 * 3_600_000).toISOString() })).status).toBe(200);
    expect(await staffRow(other)).toMatchObject({ statementCheck: 'MATCHED', possibleDuplicate: false });
  });

  it('afterwards: customer funds equal what customers own, and the audit chain is whole', async () => {
    expect(await ledger.verifyBalances()).toEqual([]);
    const rec = await t.request('GET', '/v1/staff/deposits/reconciliation', { cookie: fin1.cookie });
    expect(rec.json['balanced']).toBe(true);
    const { rows } = await sql<{ credited: string; lines: string }>`
      SELECT (SELECT sum(amount_irr) FROM deposits WHERE state = 'APPROVED')::text AS credited,
             (SELECT sum(r.amount_irr) FROM bank_statement_rows r JOIN deposits d ON d.id = r.matched_deposit_id WHERE d.state = 'APPROVED' AND r.company_iban = ${companyIban})::text AS lines`.execute(ctx!.db);
    expect(rows[0]!.credited).toBe(rows[0]!.lines);
    const chain = await sql<{ broken: string | null }>`SELECT audit_verify_chain() AS broken`.execute(ctx!.db);
    expect(chain.rows[0]!.broken).toBeNull();
  });
});
