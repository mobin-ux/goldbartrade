import type { BankFileMapping } from '@sharghi/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { SHELL } from '../test-shell.js';

/* Bank statement file and hand check on the deposits screen (P6-53 to P6-61). */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const ME = SHELL.shell.staff.id;

type Call = { method: string; path: string; body: Record<string, unknown>; idempotencyKey: string | null };

const row = (over: Record<string, unknown> = {}) => ({
  id: ID(1),
  amountIrr: '1500000000',
  amountToman: '150000000',
  state: 'AWAITING_STATEMENT',
  trackingNumber: '11465581',
  bankCode: '012',
  paidAt: '2026-11-21T08:30:00.000Z',
  sourceCardMasked: '6104-33**-****-4218',
  cardCheck: 'PASS',
  statementCheck: 'PENDING',
  rejectReason: null,
  refundToMasked: null,
  createdAt: '2026-11-21T08:31:00.000Z',
  decidedAt: null,
  ref: 'D-4A5B10',
  customerId: ID(50),
  customerName: 'سارا محمدی',
  customerLevel: 'L2',
  customerMobileMasked: '+98912***4510',
  firstApprovedBy: null,
  firstApprovedByName: null,
  approvedBy: null,
  approvedByName: null,
  rejectNote: null,
  receivingAccount: { bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' },
  hasReceipt: true,
  statementRow: null,
  bankLineBy: null,
  bankLineByName: null,
  possibleDuplicate: false,
  ...over,
});
const LINE = { occurredAt: '2026-11-21T08:31:00.000Z', amountIrr: '1500000000', trackingNumber: '11465581', payerMasked: null, source: 'MANUAL', confirmedByFile: false };

const MAPPING: BankFileMapping = { firstRow: 1, dateColumn: 0, timeColumn: null, trackingColumn: 1, amountColumn: 2, directionColumn: null, payerColumn: null, currency: 'IRR' };
const PREVIEW = {
  format: 'XLSX',
  rowCount: 3,
  columnCount: 4,
  rows: [
    ['تاریخ', 'پیگیری', 'واریز', 'شرح'],
    ['1405/08/30', '11465581', '1,500,000,000', 'x'],
    ['1405/08/30', '99', '7', 'y'],
  ],
  mapping: MAPPING,
  mappingSource: 'SUGGESTED',
  result: {
    ok: true,
    credits: 2,
    totalIrr: '1500000070',
    skipped: { debits: 1, noTracking: 0, other: 2 },
    sample: [{ row: 2, occurredAt: '2026-11-20T20:30:00.000Z', trackingNumber: '11465581', amountIrr: '1500000000', payerMasked: null }],
  },
};
const LINES = {
  lines: [
    { id: ID(70), occurredAt: '2026-11-21T08:31:00.000Z', trackingNumber: '11465518', amountIrr: '1500000000', payerMasked: '6104-33**-****-4218', source: 'FILE', sameAmount: true },
    { id: ID(71), occurredAt: '2026-11-21T08:31:00.000Z', trackingNumber: '11465581', amountIrr: '150000000', payerMasked: null, source: 'FILE', sameAmount: false },
  ],
};

async function openPage({ deposit = row(), lines = LINES, post = () => [200, {}] }: { deposit?: unknown | (() => unknown); lines?: unknown; post?: (call: Call) => [number, unknown] }): Promise<Call[]> {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const call: Call = {
        method: init?.method ?? 'GET',
        path,
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {},
        idempotencyKey: new Headers(init?.headers).get('Idempotency-Key'),
      };
      calls.push(call);
      if (call.method === 'POST') {
        const [status, body] = post(call);
        return Response.json(body, { status });
      }
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path.endsWith('/bank-lines')) return Response.json(lines);
      if (path === '/v1/staff/deposits')
        return Response.json({
          deposits: typeof deposit === 'function' ? (deposit as () => unknown[])() : [deposit],
          counts: { pending: 1, approved: 0, rejected: 0 },
          kpis: { pendingCount: 1, pendingIrr: '1500000000', approvedTodayCount: 0, approvedTodayIrr: '0', rejectedTodayCount: 0, topRejectReasonToday: null, avgReviewSeconds: null },
          singleApproverCapToman: '300000000',
          receivingAccounts: [{ id: ID(60), bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' }],
        });
      return Response.json(SHELL);
    }),
  );
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/deposits'] }))} />);
  await screen.findByRole('region', { name: 'بررسی رسید' });
  return calls;
}

const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled;

async function openFile(name = 'statement.xlsx', content: BlobPart = 'PK'): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'ورود صورت‌حساب بانک' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('فایل صورت‌حساب'), { target: { files: [new File([content], name)] } });
  return dialog;
}

describe('bank statement file', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('guesses the columns, re-reads on a change, then imports and shows the conflicts', async () => {
    const calls = await openPage({
      post: (c) =>
        c.path.endsWith('/read')
          ? [200, { preview: { ...PREVIEW, ...(c.body['mapping'] ? { mapping: c.body['mapping'], mappingSource: 'GIVEN' } : {}) } }]
          : [
              201,
              {
                importId: ID(80),
                credits: 2,
                inserted: 1,
                alreadyKnown: 0,
                confirmedManual: 1,
                conflicts: [{ trackingNumber: '99', fileIrr: '70', recordedIrr: '700', manual: true }],
                skipped: PREVIEW.result.skipped,
                receiptsFound: 1,
              },
            ],
    });
    const dialog = await openFile();
    const store = within(dialog).getByRole('button', { name: 'ثبت و تطبیق رسیدها' });
    expect(isDisabled(store)).toBe(true);
    expect(await within(dialog).findByText('۲ واریز خوانده می‌شود · جمع ۱۵۰٬۰۰۰٬۰۰۷ تومان')).toBeTruthy();
    expect((within(dialog).getByLabelText('مبلغ واریز (بستانکار)') as HTMLSelectElement).selectedOptions[0]!.textContent).toBe('واریز (ستون ۳)');

    type('واحد مبلغ در فایل', 'TOMAN');
    await waitFor(() => expect(isDisabled(store)).toBe(false));
    fireEvent.click(store);
    expect(await within(dialog).findByText('۱ رسید منتظر، در این صورت‌حساب پیدا شد')).toBeTruthy();
    expect(within(dialog).getByText('۱ شماره پیگیری با مبلغ ثبت‌شده نمی‌خواند')).toBeTruthy();
    expect(within(dialog).getByText('ثبت دستی')).toBeTruthy();

    const sent = posts(calls);
    expect(sent.map((c) => c.path.split('/').pop())).toEqual(['read', 'read', 'import']);
    expect(sent[0]!.body).toEqual({ receivingAccountId: ID(60), dataBase64: 'UEs=' });
    expect(sent[2]!.body).toEqual({ receivingAccountId: ID(60), dataBase64: 'UEs=', mapping: { ...MAPPING, currency: 'TOMAN' } });
    expect(sent[2]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('a file the server cannot read, and a column that does not fit, cannot be imported', async () => {
    let reads = 0;
    await openPage({
      post: () => {
        reads += 1;
        return reads === 1
          ? [400, { code: 'UPLOAD_REJECTED', message: 'x', details: { problem: 'BINARY_XLS' } }]
          : [200, { preview: { ...PREVIEW, result: { ok: false, row: 3, problem: 'AMOUNT', text: 'نقدی' } } }];
      },
    });
    const dialog = await openFile('old.xls');
    expect(await within(dialog).findByText(/این فایل اکسل قدیمی است/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('فایل صورت‌حساب'), { target: { files: [new File(['PK'], 'b.xlsx')] } });
    expect(await within(dialog).findByText('ردیف ۳: مبلغ خوانده نشد («نقدی»)')).toBeTruthy();
    expect(isDisabled(within(dialog).getByRole('button', { name: 'ثبت و تطبیق رسیدها' }))).toBe(true);
  });

  it('a file over the limit is never sent', async () => {
    const calls = await openPage({});
    const dialog = await openFile('big.xlsx', new Uint8Array(4 * 1024 * 1024 + 1));
    expect(await within(dialog).findByText(/حجم فایل بیشتر از ۴ مگابایت است/)).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
  });
});

describe('checking one receipt by hand', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('picks a line from the bank file; a line with another amount cannot be picked', async () => {
    const calls = await openPage({});
    fireEvent.click(screen.getByRole('button', { name: 'بررسی در موبایل‌بانک' }));
    const dialog = await screen.findByRole('alertdialog');
    const [same, other] = (await within(dialog).findAllByRole('radio')) as HTMLInputElement[];
    expect(other!.disabled).toBe(true);
    const confirm = within(dialog).getByRole('button', { name: 'ثبت ردیف بانک' });
    expect(isDisabled(confirm)).toBe(true);
    fireEvent.click(same!);
    fireEvent.click(confirm);
    expect(await screen.findByText('بررسی بانک ثبت شد')).toBeTruthy();
    expect(posts(calls)[0]).toMatchObject({ path: `/v1/staff/deposits/${ID(1)}/bank-line`, body: { kind: 'EXISTING', lineId: ID(70) } });
    expect(posts(calls)[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('types the line in Rial with Persian digits, and explains a refusal', async () => {
    const calls = await openPage({ lines: { lines: [] }, post: () => [422, { code: 'BANK_LINE_MISMATCH', message: 'x' }] });
    fireEvent.click(screen.getByRole('button', { name: 'بررسی در موبایل‌بانک' }));
    const dialog = await screen.findByRole('alertdialog');
    await within(dialog).findByLabelText('زمان در بانک');
    const confirm = within(dialog).getByRole('button', { name: 'ثبت ردیف بانک' });
    type('شماره پیگیری', '۱۱۴۶۵۵۸۱');
    type('مبلغ در بانک (ریال)', '۱٬۵۰۰٬۰۰۰٬۰۰۰');
    expect(within(dialog).getByText('برابر ۱۵۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    type('مبلغ در بانک (ریال)', '150000000');
    expect(within(dialog).getByText(/این عدد به تومان است/)).toBeTruthy();
    type('مبلغ در بانک (ریال)', '1490000000');
    expect(within(dialog).getByText('برابر ۱۴۹٬۰۰۰٬۰۰۰ تومان؛ با مبلغ رسید (۱۵۰٬۰۰۰٬۰۰۰ تومان) یکی نیست')).toBeTruthy();
    type('مبلغ در بانک (ریال)', '۱٬۵۰۰٬۰۰۰٬۰۰۰');
    // the receipt's day is already there; only the time is missing
    expect((within(dialog).getByLabelText('زمان در بانک') as HTMLInputElement).value).toBe('۱۴۰۵/۰۸/۳۰ ');
    type('زمان در بانک', '۱۴۰۵/۱۳/۰۱ ۱۰:۰۰');
    expect(isDisabled(confirm)).toBe(true);
    type('زمان در بانک', '۱۴۰۵/۰۸/۳۰ ۱۲:۰۱');
    type('کارت یا شبای واریزکننده (اختیاری)', '6104 3377');
    expect(isDisabled(confirm)).toBe(true);
    type('کارت یا شبای واریزکننده (اختیاری)', '6104-3377-8899-4218');
    fireEvent.click(confirm);
    expect(await within(dialog).findByText(/مبلغ بانک با مبلغ رسید یکی نیست؛ چیزی ثبت نشد/)).toBeTruthy();
    expect(posts(calls)[0]!.body).toEqual({ kind: 'TYPED', trackingNumber: '11465581', amountIrr: '1500000000', occurredAt: '2026-11-21T08:31:00.000Z', payerRef: '6104337788994218' });
  });

  it('after the check it goes straight to the approval, and stays on this receipt when a newer one arrives', async () => {
    let checked = false;
    const newer = row({ id: ID(2), customerName: 'رضا حسینی', trackingNumber: '222222' });
    const calls = await openPage({
      deposit: () => (checked ? [newer, row({ statementCheck: 'MATCHED', statementRow: LINE, bankLineBy: ME, bankLineByName: 'الهام رستمی' })] : [row()]),
      post: () => {
        checked = true;
        return [200, {}];
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بررسی در موبایل‌بانک' }));
    const check = await screen.findByRole('alertdialog');
    expect(within(check).getByText(/می‌توانید همین رسید را تأیید کنید/)).toBeTruthy();
    fireEvent.click((await within(check).findAllByRole('radio'))[0]!);
    fireEvent.click(within(check).getByRole('button', { name: 'ثبت ردیف بانک' }));
    const approve = await screen.findByText(/سارا محمدی.*کیف پول|کیف پول.*سارا محمدی/);
    fireEvent.click(within(approve.closest('[role=alertdialog]') as HTMLElement).getByRole('button', { name: 'تأیید و افزودن به کیف پول' }));
    await waitFor(() => expect(posts(calls)).toHaveLength(2));
    expect(posts(calls)[1]!.path).toBe(`/v1/staff/deposits/${ID(1)}/approve`);
  });

  it('above the cap it says a colleague must approve as well', async () => {
    await openPage({ deposit: row({ amountIrr: '4000000000', amountToman: '400000000' }) });
    fireEvent.click(screen.getByRole('button', { name: 'بررسی در موبایل‌بانک' }));
    expect(await screen.findByText(/بیشتر از ۳۰۰ میلیون.*همکار دیگری هم/)).toBeTruthy();
  });

  it('whoever checked the payment or uploaded the file may approve it, and sees who recorded the line', async () => {
    const approveBtn = () => screen.getByRole('button', { name: 'تأیید و افزودن به کیف پول' });
    await openPage({ deposit: row({ statementCheck: 'MATCHED', statementRow: { ...LINE, source: 'FILE' } }) });
    expect(isDisabled(approveBtn())).toBe(false);
    cleanup();

    await openPage({ deposit: row({ statementCheck: 'MATCHED', statementRow: { ...LINE }, bankLineBy: ME, bankLineByName: 'الهام رستمی' }) });
    expect(screen.queryByText(/با همکار دیگری است/)).toBeNull();
    expect(isDisabled(approveBtn())).toBe(false);
    cleanup();

    await openPage({
      deposit: row({ statementCheck: 'MATCHED', statementRow: { ...LINE, trackingNumber: '777001' }, bankLineBy: ID(90), bankLineByName: 'نیما احمدی', possibleDuplicate: true }),
    });
    expect(screen.getByText('در موبایل‌بانک دیده و ثبت شد')).toBeTruthy();
    expect(screen.getByText(/ثبت: نیما احمدی/)).toBeTruthy();
    expect(screen.getByText('شاید این واریز قبلاً حساب شده باشد')).toBeTruthy();
    expect(screen.getByText('شماره پیگیری بانک با رسید فرق دارد')).toBeTruthy();
    expect(isDisabled(approveBtn())).toBe(false);
  });
});
