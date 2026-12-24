import type { HandStatement, HandStatementDraft, SegregationView } from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, formatToman, normaliseDigits, t, tDynamic, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useRuleText } from '../two-person.js';
import { LoadError, TableSkeleton } from './common.js';

/**
 * The balance of one day from mobile banking (P6-63): staff tick what the bank shows, add what only
 * the bank knows, and type the closing balance. Nothing is recorded until it adds up to the Rial;
 * the server derives every figure again from its own records.
 */

const KEY = ['staff-reconcile'] as const;
const ERRORS: Readonly<Record<string, MessageKey>> = {
  NETWORK: 'admin.bank.err.NETWORK',
  STATEMENT_PERIOD_OVERLAP: 'admin.balance.err.STATEMENT_PERIOD_OVERLAP',
  RECONCILIATION_TOO_EARLY: 'admin.balance.err.RECONCILIATION_TOO_EARLY',
  STATEMENT_INVALID: 'admin.balance.err.STATEMENT_INVALID',
  DUPLICATE_TRACKING_NUMBER: 'admin.balance.err.DUPLICATE_TRACKING_NUMBER',
  ILLEGAL_STATE: 'admin.balance.err.ILLEGAL_STATE',
};
const explain = (error: string): string => {
  const key = ERRORS[error.split(':')[0]!];
  return key ? t(key) : error;
};

/** A balance may be overdrawn; separators and Persian digits are fine. */
const whole = (text: string): string => normaliseDigits(text).replace(/[,٬،\s]/g, '').replace('−', '-');
/** In Rial, as mobile banking shows it, so the two can be compared digit by digit. */
const rial = (v: bigint): string => `${v < 0n ? '−' : ''}${formatToman(v < 0n ? -v : v)} ${t('admin.balance.rial')}`;
const when = (iso: string): string => formatTehranJalali(new Date(iso), 'yyyy/MM/dd HH:mm');

type Line = HandStatementDraft['lines'][number];
type Other = { key: number; direction: 'CREDIT' | 'DEBIT'; amount: string; tracking: string };

const otherOk = (o: Other): boolean => /^[1-9]\d{0,17}$/.test(whole(o.amount)) && (o.tracking.trim() === '' || /^[A-Za-z0-9-]{4,40}$/.test(normaliseDigits(o.tracking).trim()));
const signed = (direction: 'CREDIT' | 'DEBIT', amount: bigint): bigint => (direction === 'CREDIT' ? amount : -amount);

export function DayBalanceDialog({ date, dayLabel, iban, onClose, onDone }: { date: string; dayLabel: string; iban?: string | undefined; onClose: () => void; onDone: () => void }) {
  const seg = useStaffQuery<{ segregation: SegregationView }>([...KEY, 'segregation'], '/v1/staff/treasury/segregation');
  const accounts = seg.data ? [...seg.data.segregation.accounts.customerFunds, ...seg.data.segregation.accounts.operating] : [];
  const [picked, setPicked] = useState<string | null>(iban ?? null);
  const account = picked ?? accounts[0]?.iban;
  const action = useStaffAction(KEY);
  const rerun = useStaffAction(KEY);
  const [body, setBody] = useState<HandStatement | null>(null);

  async function save() {
    if (!body || (await action.run('/v1/staff/bank-statements/by-hand', body)) === null) return;
    // the day is checked again at once, so its list shows what is still open
    await rerun.run(`/v1/staff/reconciliation/days/${date}/run`);
    onDone();
    onClose();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={fillMessage(t('admin.balance.title'), { day: dayLabel })}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={!body || action.busy || rerun.busy} onClick={() => void save()}>
            {t('admin.balance.save')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.balance.text')}</p>
        {seg.isError ? <LoadError error={seg.error} /> : null}
        {accounts.length > 1 ? (
          <div className="adm-field">
            <label htmlFor="bal-account" className="adm-field__label">
              {t('admin.reconcile.upload.account')}
            </label>
            <div className="adm-inp">
              <select
                id="bal-account"
                value={account}
                onChange={(e) => {
                  setPicked(e.target.value);
                  setBody(null);
                  action.clearError();
                }}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.iban}>
                    {a.bankNameFa} · {a.iban}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
        {account ? <DayLines key={account} date={date} iban={account} onChange={setBody} /> : seg.isPending ? <TableSkeleton /> : null}
        {action.error ? <Alert tone="danger" title={explain(action.error)} /> : null}
      </div>
    </Dialog>
  );
}

function DayLines({ date, iban, onChange }: { date: string; iban: string; onChange: (body: HandStatement | null) => void }) {
  const rule = useRuleText();
  // outside the page's key: recording must not refetch a draft that no longer exists
  const draft = useStaffQuery<{ draft: HandStatementDraft }>(['staff-day-balance', iban, date], `/v1/staff/bank-statements/by-hand?companyIban=${iban}&date=${date}`);
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [others, setOthers] = useState<Other[]>([]);
  const [opening, setOpening] = useState('');
  const [closing, setClosing] = useState('');
  if (draft.isPending) return <TableSkeleton />;
  if (draft.isError) {
    const code = (draft.error as { code?: string }).code ?? '';
    return ERRORS[code] ? <Alert tone="info" title={t(ERRORS[code])} /> : <LoadError error={draft.error} />;
  }
  const d = draft.data.draft;
  // what was recorded during the day is expected in the bank; what came later only if the bank shows it
  const ticked = (l: Line, set: ReadonlySet<string>): boolean => l.later === set.has(l.ref);

  /** Every change goes through here, so the parent always holds exactly what is on screen. */
  function change(next: { flipped?: ReadonlySet<string>; others?: Other[]; opening?: string; closing?: string }) {
    const s = { flipped, others, opening, closing, ...next };
    if (next.flipped) setFlipped(next.flipped);
    if (next.others) setOthers(next.others);
    if (next.opening !== undefined) setOpening(next.opening);
    if (next.closing !== undefined) setClosing(next.closing);
    const sum = total(s);
    onChange(
      sum.difference === 0n && s.others.every(otherOk)
        ? {
            companyIban: iban,
            date,
            openingBalanceIrr: d.openingBalanceIrr === null ? whole(s.opening) : null,
            closingBalanceIrr: whole(s.closing),
            lines: d.lines.filter((l) => ticked(l, s.flipped)).map((l) => l.ref),
            otherLines: s.others.map((o) => ({ direction: o.direction, amountIrr: whole(o.amount), trackingNumber: normaliseDigits(o.tracking).trim() || null })),
          }
        : null,
    );
  }
  function total(s: { flipped: ReadonlySet<string>; others: Other[]; opening: string; closing: string }): { expected: bigint | null; difference: bigint | null } {
    const start = d.openingBalanceIrr ?? whole(s.opening);
    if (!/^-?\d{1,18}$/.test(start)) return { expected: null, difference: null };
    let expected = BigInt(start);
    for (const l of d.lines) if (ticked(l, s.flipped)) expected += signed(l.direction, BigInt(l.amountIrr));
    for (const o of s.others) if (otherOk(o)) expected += signed(o.direction, BigInt(whole(o.amount)));
    const end = whole(s.closing);
    return { expected, difference: /^-?\d{1,18}$/.test(end) ? BigInt(end) - expected : null };
  }
  const now = total({ flipped, others, opening, closing });
  const toggle = (ref: string) => {
    const next = new Set(flipped);
    if (!next.delete(ref)) next.add(ref);
    change({ flipped: next });
  };
  const edit = (key: number, patch: Partial<Other>) => change({ others: others.map((o) => (o.key === key ? { ...o, ...patch } : o)) });
  const group = (lines: Line[], label: string) =>
    lines.length === 0 ? null : (
      <fieldset className="adm-rec__choices">
        <legend className="adm-field__label">{label}</legend>
        <div className="adm-balance__lines" tabIndex={0} role="group" aria-label={label}>
          {lines.map((l) => (
            <label key={l.ref} className="adm-reason">
              <input type="checkbox" checked={ticked(l, flipped)} onChange={() => toggle(l.ref)} />
              <span>
                {tDynamic(`admin.balance.kind.${l.kind}`)} · {t(l.direction === 'CREDIT' ? 'admin.balance.in' : 'admin.balance.out')} {rial(BigInt(l.amountIrr))}
                <span className="adm-bank__line-sub">
                  {when(l.at)}
                  {l.trackingNumber ? (
                    <>
                      {' · '}
                      <bdi>{toPersianDigits(l.trackingNumber)}</bdi>
                    </>
                  ) : null}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    );

  return (
    <>
      {d.openingBalanceIrr === null ? (
        <div className="adm-field">
          <label htmlFor="bal-open" className="adm-field__label">
            {t('admin.balance.opening')}
          </label>
          <div className="adm-inp">
            <input id="bal-open" dir="ltr" inputMode="numeric" autoComplete="off" value={opening} onChange={(e) => change({ opening: e.target.value })} />
          </div>
          <p className="adm-field__hint">{t('admin.balance.openingHint')}</p>
        </div>
      ) : (
        <p className="adm-dlg__text">{fillMessage(t('admin.balance.from'), { time: when(d.periodFrom), amount: rial(BigInt(d.openingBalanceIrr)) })}</p>
      )}
      {d.lines.length === 0 ? <Alert tone="info" title={t('admin.balance.none')} /> : null}
      {group(
        d.lines.filter((l) => !l.later),
        t('admin.balance.lines'),
      )}
      {group(
        d.lines.filter((l) => l.later),
        t('admin.balance.later'),
      )}
      {others.map((o, n) => (
        <div key={o.key} className="adm-balance__other" role="group" aria-label={fillMessage(t('admin.balance.other'), { n: toPersianDigits(n + 1) })}>
          <div className="adm-inp">
            <select aria-label={t('admin.balance.direction')} value={o.direction} onChange={(e) => edit(o.key, { direction: e.target.value as Other['direction'] })}>
              <option value="DEBIT">{t('admin.balance.out')}</option>
              <option value="CREDIT">{t('admin.balance.in')}</option>
            </select>
          </div>
          <div className="adm-inp">
            <input aria-label={t('admin.bank.amountRial')} placeholder={t('admin.bank.amountRial')} dir="ltr" inputMode="numeric" autoComplete="off" value={o.amount} onChange={(e) => edit(o.key, { amount: e.target.value })} />
          </div>
          <div className="adm-inp">
            <input aria-label={t('admin.balance.tracking')} placeholder={t('admin.balance.tracking')} dir="ltr" autoComplete="off" maxLength={40} value={o.tracking} onChange={(e) => edit(o.key, { tracking: e.target.value })} />
          </div>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" aria-label={t('admin.balance.remove')} onClick={() => change({ others: others.filter((x) => x.key !== o.key) })}>
            <I.CloseIcon size={18} />
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="adm-btn adm-btn--ghost adm-btn--sm"
          disabled={others.length >= 50}
          onClick={() => change({ others: [...others, { key: (others.at(-1)?.key ?? 0) + 1, direction: 'DEBIT', amount: '', tracking: '' }] })}
        >
          <I.PlusIcon size={18} />
          {t('admin.balance.addOther')}
        </button>
        {others.length > 0 ? <p className="adm-field__hint">{rule('admin.balance.otherHint')}</p> : null}
      </div>
      <div className="adm-field">
        <label htmlFor="bal-close" className="adm-field__label">
          {t('admin.balance.closing')}
        </label>
        <div className="adm-inp">
          <input id="bal-close" dir="ltr" inputMode="numeric" autoComplete="off" value={closing} onChange={(e) => change({ closing: e.target.value })} />
        </div>
        <p className="adm-field__hint">{t('admin.balance.closingHint')}</p>
      </div>
      <div aria-live="polite">
        {now.expected === null || now.difference === null ? null : now.difference === 0n ? (
          <Alert tone="success" title={t('admin.balance.agrees')} />
        ) : (
          <Alert tone="warning" title={fillMessage(t(now.difference > 0n ? 'admin.balance.more' : 'admin.balance.less'), { amount: rial(now.difference > 0n ? now.difference : -now.difference) })}>
            {fillMessage(t('admin.balance.expected'), { amount: rial(now.expected) })} {t(now.difference > 0n ? 'admin.balance.moreHint' : 'admin.balance.lessHint')}
          </Alert>
        )}
      </div>
    </>
  );
}
