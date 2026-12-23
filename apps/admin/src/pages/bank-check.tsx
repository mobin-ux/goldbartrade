import {
  BANK_FILE_MAX_BYTES,
  type BankFileImportResult,
  type BankFileMapping,
  type BankFilePreview,
  type DepositBankLine,
  type DepositBankLines,
  type StaffDepositList,
  type StaffDepositRow,
} from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, normaliseDigits, parseTehranJalali, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useRef, useState, type ReactNode } from 'react';
import { ApiError, staffApi, useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { LoadError, TableSkeleton, tailMask, toman, when } from './common.js';

/**
 * Confirming receipts without a bank API: the bank's own statement file (P6-53), and one receipt
 * checked by hand in mobile banking (P6-54). Whoever checks may also approve up to the cap (P6-55).
 */

const KEY = ['staff-deposits'] as const;
const count = (n: number): string => toPersianDigits(n);

const ERRORS: Readonly<Record<string, MessageKey>> = {
  NETWORK: 'admin.bank.err.NETWORK',
  BANK_LINE_MISMATCH: 'admin.bank.err.BANK_LINE_MISMATCH',
  BANK_LINE_TAKEN: 'admin.bank.err.BANK_LINE_TAKEN',
  BANK_DAY_RECORDED: 'admin.bank.err.BANK_DAY_RECORDED',
  DUPLICATE_TRACKING_NUMBER: 'admin.bank.err.DUPLICATE_TRACKING_NUMBER',
  ILLEGAL_STATE: 'admin.bank.err.ILLEGAL_STATE',
  STATEMENT_INVALID: 'admin.bank.err.STATEMENT_INVALID',
};
const FILE_PROBLEMS: Readonly<Record<string, MessageKey>> = {
  EMPTY: 'admin.bank.file.EMPTY',
  BINARY_XLS: 'admin.bank.file.BINARY_XLS',
  UNSUPPORTED: 'admin.bank.file.UNSUPPORTED',
  TOO_MANY_ROWS: 'admin.bank.file.TOO_MANY_ROWS',
};

/** `useStaffAction` reports "CODE: message"; the known ones have a Persian explanation. */
function explain(error: string): string {
  const key = ERRORS[error.split(':')[0]!];
  return key ? t(key) : error;
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {label}
      </label>
      <div className="adm-inp">{children}</div>
      {hint ? <p className="adm-field__hint">{hint}</p> : null}
    </div>
  );
}

const readBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });

// ---------------------------------------------------------------------------
// The bank's file
// ---------------------------------------------------------------------------

const NO_MAPPING: BankFileMapping = {
  firstRow: 1,
  dateColumn: 0,
  timeColumn: null,
  trackingColumn: 0,
  amountColumn: 0,
  directionColumn: null,
  payerColumn: null,
  currency: 'IRR',
};

export function BankFileDialog({ accounts, onClose }: { accounts: StaffDepositList['receivingAccounts']; onClose: () => void }) {
  const action = useStaffAction(KEY);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [data, setData] = useState<string | null>(null);
  const [preview, setPreview] = useState<BankFilePreview | null>(null);
  const [mapping, setMapping] = useState<BankFileMapping | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<BankFileImportResult | null>(null);
  // a slow answer for an earlier choice must not replace the current one
  const turn = useRef(0);

  async function read(account: string, dataBase64: string, next: BankFileMapping | null) {
    const mine = (turn.current += 1);
    setReading(true);
    setProblem(null);
    action.clearError();
    try {
      const res = await staffApi<{ preview: BankFilePreview }>('/v1/staff/deposits/bank-file/read', {
        method: 'POST',
        body: { receivingAccountId: account, dataBase64, ...(next ? { mapping: next } : {}) },
      });
      if (mine !== turn.current) return;
      setPreview(res.preview);
      setMapping(next ?? res.preview.mapping);
    } catch (err) {
      if (mine !== turn.current) return;
      setPreview(null);
      const code = err instanceof ApiError ? (err.details as { problem?: string } | undefined)?.problem : undefined;
      const key = code === undefined ? undefined : FILE_PROBLEMS[code];
      setProblem(t(key ?? (err instanceof ApiError ? 'admin.bank.file.UNSUPPORTED' : 'admin.bank.err.NETWORK')));
    } finally {
      if (mine === turn.current) setReading(false);
    }
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    const mine = (turn.current += 1);
    setPreview(null);
    setMapping(null);
    setData(null);
    if (file.size > BANK_FILE_MAX_BYTES) {
      setProblem(t('admin.bank.file.TOO_LARGE'));
      return;
    }
    let dataBase64: string;
    try {
      dataBase64 = await readBase64(file);
    } catch {
      setProblem(t('admin.bank.file.UNSUPPORTED'));
      return;
    }
    if (mine !== turn.current) return;
    setData(dataBase64);
    await read(accountId, dataBase64, null);
  }

  function change(patch: Partial<BankFileMapping>) {
    if (!data) return;
    const next = { ...(mapping ?? NO_MAPPING), ...patch };
    setMapping(next);
    void read(accountId, data, next);
  }

  async function store() {
    const res = await action.run('/v1/staff/deposits/bank-file/import', { receivingAccountId: accountId, dataBase64: data, mapping });
    if (res !== null) setDone(res as unknown as BankFileImportResult);
  }

  const ready = preview?.result?.ok === true && mapping !== null && !reading;
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg adm-dlg--wide"
      title={t('admin.bank.upload')}
      footer={
        done ? (
          <button type="button" className="adm-btn adm-btn--primary" onClick={onClose}>
            {t('admin.close')}
          </button>
        ) : (
          <>
            <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="adm-btn adm-btn--primary" disabled={!ready || action.busy} onClick={() => void store()}>
              {t(action.busy ? 'admin.bank.importing' : 'admin.bank.import')}
            </button>
          </>
        )
      }
    >
      <div className="adm-dlg__body">
        {done ? (
          <ImportResult r={done} />
        ) : (
          <>
            <p className="adm-dlg__text">{t('admin.bank.uploadText')}</p>
            <Field id="bank-account" label={t('admin.bank.account')}>
              <select
                id="bank-account"
                value={accountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  if (data) void read(e.target.value, data, null);
                }}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.bankNameFa} · {tailMask(a.ibanMasked)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="adm-field">
              <label htmlFor="bank-file" className="adm-field__label">
                {t('admin.bank.file')}
              </label>
              <input id="bank-file" type="file" accept=".xlsx,.xls,.csv,.txt,.htm,.html" onChange={(e) => void pick(e.target.files?.[0])} />
            </div>
            {problem ? <Alert tone="danger" title={problem} /> : null}
            {reading && !preview ? <TableSkeleton /> : null}
            {preview ? <Columns p={preview} m={mapping} onChange={change} /> : null}
            {preview ? <Reading p={preview} /> : null}
            {action.error ? <Alert tone="danger" title={explain(action.error)} /> : null}
          </>
        )}
      </div>
    </Dialog>
  );
}

function Columns({ p, m, onChange }: { p: BankFilePreview; m: BankFileMapping | null; onChange: (patch: Partial<BankFileMapping>) => void }) {
  const first = m?.firstRow ?? 1;
  const titles = first > 0 ? p.rows[first - 1] : undefined;
  const label = (c: number): string => {
    const title = titles?.[c]?.trim();
    const place = fillMessage(t('admin.bank.col'), { n: count(c + 1) });
    return title ? `${title} (${place})` : place;
  };
  const options = Array.from({ length: p.columnCount }, (_, c) => (
    <option key={c} value={c}>
      {label(c)}
    </option>
  ));
  const column = (field: 'dateColumn' | 'trackingColumn' | 'amountColumn') => (
    <Field id={`bank-${field}`} label={t(`admin.bank.${field}`)}>
      <select id={`bank-${field}`} value={m ? m[field] : ''} onChange={(e) => onChange({ [field]: Number(e.target.value) })}>
        {m ? null : (
          <option value="" disabled>
            {t('admin.bank.choose')}
          </option>
        )}
        {options}
      </select>
    </Field>
  );
  const optional = (field: 'timeColumn' | 'directionColumn' | 'payerColumn') => (
    <Field id={`bank-${field}`} label={t(`admin.bank.${field}`)}>
      <select id={`bank-${field}`} value={m?.[field] ?? ''} onChange={(e) => onChange({ [field]: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">{t('admin.bank.none')}</option>
        {options}
      </select>
    </Field>
  );
  const top = Math.max(0, first - 1);
  const used = m ? [m.dateColumn, m.timeColumn, m.trackingColumn, m.amountColumn, m.directionColumn, m.payerColumn] : [];
  return (
    <>
      <Alert tone={p.mappingSource === null ? 'warning' : 'info'} title={t(`admin.bank.source.${p.mappingSource ?? 'NONE'}`)} />
      <div className="adm-hscroll adm-bank__rows" tabIndex={0} role="region" aria-label={t('admin.bank.rows')}>
        <table className="adm-tbl">
          <tbody>
            {p.rows.slice(top, top + 4).map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} data-used={used.includes(c) ? '1' : '0'}>
                    <bdi>{cell}</bdi>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="adm-bank__grid">
        <Field id="bank-first" label={t('admin.bank.firstRow')}>
          <select id="bank-first" value={first} onChange={(e) => onChange({ firstRow: Number(e.target.value) })}>
            {p.rows.map((_, r) => (
              <option key={r} value={r}>
                {fillMessage(t('admin.bank.row'), { n: count(r + 1) })}
              </option>
            ))}
          </select>
        </Field>
        {column('dateColumn')}
        {optional('timeColumn')}
        {column('trackingColumn')}
        {column('amountColumn')}
        <Field id="bank-currency" label={t('admin.bank.currency')}>
          <select id="bank-currency" value={m?.currency ?? 'IRR'} onChange={(e) => onChange({ currency: e.target.value as BankFileMapping['currency'] })}>
            <option value="IRR">{t('admin.bank.currency.IRR')}</option>
            <option value="TOMAN">{t('admin.bank.currency.TOMAN')}</option>
          </select>
        </Field>
        {optional('directionColumn')}
        {optional('payerColumn')}
      </div>
    </>
  );
}

/** What would be stored: the place to notice a wrong column, or Toman read as Rial. */
function Reading({ p }: { p: BankFilePreview }) {
  const r = p.result;
  if (!r) return null;
  if (!r.ok) {
    const text =
      r.problem === 'NO_CREDITS'
        ? t('admin.bank.problem.NO_CREDITS')
        : fillMessage(t('admin.bank.problem.at'), { row: count(r.row), problem: t(`admin.bank.problem.${r.problem}`), text: r.text || '—' });
    return <Alert tone="danger" title={text} />;
  }
  const { debits, noTracking, other } = r.skipped;
  return (
    <div className="adm-bank__read">
      <p className="adm-bank__sum">{fillMessage(t('admin.bank.willRead'), { n: count(r.credits), amount: toman(r.totalIrr) })}</p>
      {debits + noTracking + other > 0 ? (
        <p className="adm-field__hint">{fillMessage(t('admin.bank.skipped'), { debits: count(debits), noTracking: count(noTracking), other: count(other) })}</p>
      ) : null}
      <div className="adm-hscroll" tabIndex={0} role="region" aria-label={t('admin.bank.sample')}>
        <table className="adm-tbl">
          <thead>
            <tr>
              <th scope="col">{t('admin.dep.receipt.time')}</th>
              <th scope="col">{t('admin.dep.receipt.tracking')}</th>
              <th scope="col">{t('admin.bank.amountToman')}</th>
              <th scope="col">{t('admin.bank.payer')}</th>
            </tr>
          </thead>
          <tbody>
            {r.sample.map((s) => (
              <tr key={s.row}>
                <td>{when(s.occurredAt)}</td>
                <td>
                  <bdi>{toPersianDigits(s.trackingNumber)}</bdi>
                </td>
                <td>{toman(s.amountIrr)}</td>
                <td>{s.payerMasked ? <span dir="ltr">{tailMask(s.payerMasked)}</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ImportResult({ r }: { r: BankFileImportResult }) {
  return (
    <>
      <Alert tone={r.receiptsFound > 0 ? 'success' : 'info'} title={fillMessage(t('admin.bank.done'), { n: count(r.receiptsFound) })}>
        {fillMessage(t('admin.bank.doneLines'), { inserted: count(r.inserted), known: count(r.alreadyKnown), confirmed: count(r.confirmedManual) })}
      </Alert>
      {r.conflicts.length > 0 ? (
        <>
          <Alert tone="danger" title={fillMessage(t('admin.bank.conflicts'), { n: count(r.conflicts.length) })}>
            {t('admin.bank.conflictsText')}
          </Alert>
          <div className="adm-hscroll" tabIndex={0} role="region" aria-label={t('admin.bank.conflictsTable')}>
            <table className="adm-tbl">
              <thead>
                <tr>
                  <th scope="col">{t('admin.dep.receipt.tracking')}</th>
                  <th scope="col">{t('admin.bank.inFile')}</th>
                  <th scope="col">{t('admin.bank.recorded')}</th>
                </tr>
              </thead>
              <tbody>
                {r.conflicts.map((c, i) => (
                  <tr key={i}>
                    <td>
                      <bdi>{toPersianDigits(c.trackingNumber)}</bdi>
                    </td>
                    <td>{toman(c.fileIrr)}</td>
                    <td>
                      {toman(c.recordedIrr)} {c.manual ? <span className="adm-tag adm-tag--warning">{t('admin.bank.byHand')}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// One receipt, by hand
// ---------------------------------------------------------------------------

const TYPED = 'TYPED';
const digitsOnly = (text: string): string => normaliseDigits(text).replace(/[,٬،\s]/g, '');

/** `capText` is set when the amount needs a second approver. */
export function BankLineDialog({ d, capText, onClose, onDone }: { d: StaffDepositRow; capText: string | null; onClose: () => void; onDone: () => void }) {
  const action = useStaffAction(KEY);
  const found = useStaffQuery<DepositBankLines>([...KEY, 'lines', d.id], `/v1/staff/deposits/${d.id}/bank-lines`);
  const [choice, setChoice] = useState<string | null>(null);
  const [tracking, setTracking] = useState('');
  const [amount, setAmount] = useState('');
  // the receipt's day is filled in; the time is what the bank shows
  const [time, setTime] = useState(() => formatTehranJalali(new Date(d.paidAt), 'yyyy/MM/dd '));
  const [payer, setPayer] = useState('');

  const lines = found.data?.lines ?? [];
  const picked = choice ?? (found.data && lines.length === 0 ? TYPED : null);
  const at = parseTehranJalali(time);
  const rial = digitsOnly(amount);
  const ref = normaliseDigits(payer).replace(/[\s-]/g, '').toUpperCase();
  const trk = normaliseDigits(tracking).trim();
  const amountOk = /^[1-9]\d{0,17}$/.test(rial);
  const amountHint = !amountOk
    ? t('admin.bank.amountHint')
    : BigInt(rial) === BigInt(d.amountIrr)
      ? fillMessage(t('admin.bank.equals'), { amount: toman(rial) })
      : BigInt(rial) * 10n === BigInt(d.amountIrr)
        ? t('admin.bank.tomanSlip')
        : fillMessage(t('admin.bank.differs'), { amount: toman(rial), receipt: toman(d.amountIrr) });
  const payerOk = ref === '' || /^(\d{16}|IR\d{24})$/.test(ref);
  const typed: DepositBankLine | null =
    at && amountOk && payerOk && trk.length >= 4
      ? { kind: TYPED, trackingNumber: trk, amountIrr: rial, occurredAt: at.toISOString(), ...(ref ? { payerRef: ref } : {}) }
      : null;
  const body: DepositBankLine | null = picked === null ? null : picked === TYPED ? typed : { kind: 'EXISTING', lineId: picked };

  async function record() {
    if ((await action.run(`/v1/staff/deposits/${d.id}/bank-line`, body)) !== null) onDone();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={t('admin.bank.hand')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={!body || action.busy} onClick={() => void record()}>
            {t('admin.bank.handConfirm')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">
          {fillMessage(t('admin.bank.handText'), { amount: toman(d.amountIrr), time: when(d.paidAt) })} <bdi>{toPersianDigits(d.trackingNumber)}</bdi>
        </p>
        {found.isPending ? <TableSkeleton /> : found.isError ? <LoadError error={found.error} /> : null}
        {found.data ? (
          <div role="radiogroup" aria-label={t('admin.bank.lines')} className="adm-reasons">
            {lines.map((l) => (
              <label key={l.id} className="adm-reason">
                <input type="radio" name="bank-line" checked={picked === l.id} disabled={!l.sameAmount} onChange={() => setChoice(l.id)} />
                <span>
                  {toman(l.amountIrr)} {t('common.toman')} · <bdi>{toPersianDigits(l.trackingNumber)}</bdi>
                  <span className="adm-bank__line-sub">
                    {when(l.occurredAt)}
                    {l.payerMasked ? (
                      <>
                        {' · '}
                        <span dir="ltr">{tailMask(l.payerMasked)}</span>
                      </>
                    ) : null}
                    {l.sameAmount ? null : ` · ${t('admin.bank.otherAmount')}`}
                  </span>
                </span>
              </label>
            ))}
            <label className="adm-reason">
              <input type="radio" name="bank-line" checked={picked === TYPED} onChange={() => setChoice(TYPED)} />
              <span>
                {t('admin.bank.type')}
                <span className="adm-bank__line-sub">{t('admin.bank.typeSub')}</span>
              </span>
            </label>
          </div>
        ) : null}
        {picked === TYPED ? (
          <div className="adm-bank__grid">
            <Field id="bl-trk" label={t('admin.dep.receipt.tracking')}>
              <input id="bl-trk" dir="ltr" autoComplete="off" maxLength={40} value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </Field>
            <Field
              id="bl-amt"
              label={t('admin.bank.amountRial')}
              hint={amountHint}
            >
              <input id="bl-amt" dir="ltr" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field id="bl-time" label={t('admin.bank.time')} hint={t('admin.bank.timeHint')}>
              <input id="bl-time" dir="ltr" autoComplete="off" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <Field id="bl-payer" label={t('admin.bank.payerOptional')} hint={t(payerOk ? 'admin.bank.payerHint' : 'admin.bank.payerBad')}>
              <input id="bl-payer" dir="ltr" autoComplete="off" value={payer} onChange={(e) => setPayer(e.target.value)} />
            </Field>
          </div>
        ) : null}
        <div className="adm-dlg__info">
          <I.InfoIcon size={18} />
          <span>{capText === null ? t('admin.bank.afterOne') : fillMessage(t('admin.bank.afterTwo'), { cap: capText })}</span>
        </div>
        {action.error ? <Alert tone="danger" title={explain(action.error)} /> : null}
      </div>
    </Dialog>
  );
}
