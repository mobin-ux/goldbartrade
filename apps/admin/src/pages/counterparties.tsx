import {
  COUNTERPARTY_TYPES,
  type CounterpartyDetail,
  type CounterpartyType,
  type CounterpartyView,
  type HedgeTradeView,
  type SettlementTerms,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatFeePercent,
  formatGramsFromMg,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  normaliseDigits,
  t,
  toPersianDigits,
} from '@sharghi/i18n';
import { asRial, rialToTomanFloor } from '@sharghi/money';
import { Alert, Dialog } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { sentOrApplied, useRuleText } from '../two-person.js';
import {
  AdmCard,
  AdmPageHead,
  Flash,
  LoadError,
  StatusDot,
  TableSkeleton,
  useFlash,
  type StatusDotTone,
} from './common.js';
import { Glance } from './orders.js';
import { gramsShort } from './treasury.js';

const CP_KEY = ['staff-counterparties'] as const;
const MILLION = 1_000_000n;
const digitsOnly = (v: string): string => normaliseDigits(v).replace(/[^0-9]/g, '');
const count = (n: number | string | bigint): string => toPersianDigits(n.toString());
const tomanToRialString = (toman: string): string =>
  toman === '' || /^0+$/.test(toman) ? '0' : `${toman.replace(/^0+/, '')}0`;
const tomanOf = (irr: string): bigint => rialToTomanFloor(asRial(BigInt(irr)));

const STATUS_TONE: Record<CounterpartyView['status'], StatusDotTone> = {
  ACTIVE: 'success',
  LIMITED: 'warning',
  SUSPENDED: 'danger',
};

/** "۵٫۰۰۰ گرم" / "۳ سکه" (full grams). */
export function qtyLabel(unit: CounterpartyView['unit'], qty: string | bigint): string {
  return unit === 'XAU750_MG'
    ? `${formatGramsFromMg(BigInt(qty))} ${t('admin.counterparties.grams')}`
    : `${count(qty)} ${t('admin.counterparties.coins')}`;
}

const shortQty = (unit: CounterpartyView['unit'], qty: string | bigint): string =>
  unit === 'XAU750_MG'
    ? `${gramsShort(qty)} ${t('admin.counterparties.grams')}`
    : `${count(qty)} ${t('admin.counterparties.coins')}`;

function settle(days: number): string {
  if (days === 0) return t('admin.counterparties.sameDay');
  if (days === 1) return t('admin.counterparties.nextDay');
  return `${count(days)} ${t('admin.counterparties.days')}`;
}

const termsLabel = (s: SettlementTerms): string =>
  `${t(`admin.counterparties.mode.${s.mode}`)} · ${settle(s.settlementDays)}`;

/** "۵ تا ۲۰۰ گرم" / "۱ تا ۲۰ سکه". */
function lotsLabel(c: CounterpartyView): string {
  const n = (q: string): string => (c.unit === 'XAU750_MG' ? gramsShort(q) : count(q));
  return `${n(c.minLot)} ${t('admin.counterparties.to')} ${n(c.maxLot)} ${t(c.unit === 'XAU750_MG' ? 'admin.counterparties.grams' : 'admin.counterparties.coins')}`;
}

/** The list writes "۱٬۵۰۰ م" for whole millions; anything else in whole Toman. */
function creditShort(irr: string): string {
  const toman = tomanOf(irr);
  return toman % MILLION === 0n
    ? fillMessage(t('admin.counterparties.millionShort'), { n: formatToman(toman / MILLION) })
    : formatToman(toman);
}

function creditLong(irr: string): string {
  const toman = tomanOf(irr);
  return toman % MILLION === 0n && toman > 0n
    ? fillMessage(t('admin.counterparties.millionToman'), { n: formatToman(toman / MILLION) })
    : `${formatTomanFromRial(irr)} ${t('common.toman')}`;
}

/** Whole percent of the limit used (bar geometry). */
const usedPct = (ppm: string | null): number =>
  ppm === null ? 0 : Math.min(100, Number(BigInt(ppm) / 10_000n));

export function CounterpartiesPage() {
  const [type, setType] = useState<'ALL' | CounterpartyType>('ALL');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const flash = useFlash();
  const q = useStaffQuery<{ counterparties: CounterpartyView[] }>(
    [...CP_KEY, type],
    `/v1/staff/counterparties${type === 'ALL' ? '' : `?type=${type}`}`,
  );
  const needle = search.trim();
  const list = q.data?.counterparties.filter((c) => needle === '' || c.name.includes(needle));
  const selected = picked ?? list?.[0]?.id ?? null;
  return (
    <>
      <AdmPageHead title={t('admin.counterparties')} subtitle={t('admin.counterparties.subtitle')}>
        <button type="button" className="adm-btn adm-btn--primary" onClick={() => setAdding(true)}>
          <I.PlusIcon size={18} />
          {t('admin.counterparties.add')}
        </button>
      </AdmPageHead>
      <section className="adm-card adm-cp" aria-label={t('admin.counterparties')}>
        <div className="adm-cp__filters">
          <label className="adm-osearch adm-cp__search">
            <I.SearchIcon size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('admin.counterparties.form.name')}
              aria-label={t('admin.counterparties.form.name')}
            />
          </label>
          <div className="adm-inp adm-cp__type">
            <select
              aria-label={t('admin.counterparties.typeLabel')}
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
            >
              <option value="ALL">{t('admin.counterparties.filter.ALL')}</option>
              {COUNTERPARTY_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`admin.counterparties.type.${k}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {q.isPending ? (
          <TableSkeleton />
        ) : q.isError || !list ? (
          <LoadError error={q.error} />
        ) : (
          <div className="adm-hscroll">
            <table className="adm-tbl adm-cp__tbl" aria-label={t('admin.counterparties')}>
              <thead>
                <tr>
                  <th scope="col">{t('admin.counterparties.col.name')}</th>
                  <th scope="col">{t('admin.counterparties.col.terms')}</th>
                  <th scope="col">{t('admin.counterparties.col.lots')}</th>
                  <th scope="col" className="adm-tbl__end">
                    {t('admin.counterparties.col.credit')}
                  </th>
                  <th scope="col">{t('admin.counterparties.col.used')}</th>
                  <th scope="col">{t('admin.counterparties.col.score')}</th>
                  <th scope="col">{t('admin.counterparties.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => {
                  const pct = usedPct(c.creditUsedPpm);
                  return (
                    <tr
                      key={c.id}
                      className={c.id === selected ? 'adm-cp__row--on' : undefined}
                      onClick={() => setPicked(c.id)}
                    >
                      <td>
                        <button
                          type="button"
                          className="adm-cp__pick"
                          aria-pressed={c.id === selected}
                          onClick={() => setPicked(c.id)}
                        >
                          <span className="adm-who">
                            <span className="adm-who__name">{c.name}</span>
                            <span className="adm-who__sub">
                              {t(`admin.counterparties.type.${c.type}`)}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td>{termsLabel(c.settlementTerms)}</td>
                      <td>{lotsLabel(c)}</td>
                      <td className="adm-tbl__end">{creditShort(c.creditLimitIrr)}</td>
                      <td>
                        <span className="adm-cp__use">
                          <span className="adm-caption">
                            {c.creditUsedPpm === null
                              ? '—'
                              : `${formatFeePercent(BigInt(c.creditUsedPpm) - (BigInt(c.creditUsedPpm) % 10_000n))} ${t('admin.counterparties.usedSuffix')}`}
                          </span>
                          <span className="adm-hdg__meter adm-cp__meter" aria-hidden="true">
                            <span
                              className={`adm-hdg__meter-fill${pct >= 50 ? ' adm-hdg__meter-fill--warning' : ''}`}
                              style={{ width: `${pct}%` }}
                            />
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="adm-cp__score">{count(c.score)}</span>
                      </td>
                      <td>
                        <StatusDot tone={STATUS_TONE[c.status]}>
                          {c.statusReason && c.status !== 'ACTIVE'
                            ? `${t(`admin.counterparties.status.${c.status}`)} · ${c.statusReason}`
                            : t(`admin.counterparties.status.${c.status}`)}
                        </StatusDot>
                        {c.pendingApprovals.length > 0 ? (
                          <span className="adm-caption adm-cp__pending">
                            {t('admin.counterparties.pendingApproval')}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.length === 0 ? (
              <p className="adm-empty adm-card__body">{t('common.empty')}</p>
            ) : null}
          </div>
        )}
      </section>
      {selected ? <Detail id={selected} onFlash={flash.show} /> : null}
      {adding ? (
        <CreateDialog
          onClose={() => setAdding(false)}
          onDone={() => flash.show(t('admin.counterparties.added'))}
        />
      ) : null}
      <Flash message={flash.message} />
    </>
  );
}

const TRADE_TONE: Record<HedgeTradeView['state'], StatusDotTone> = {
  OPEN: 'warning',
  SETTLED: 'success',
  DISCREPANCY: 'danger',
  CANCELLED: 'neutral',
};

/** A settled trade that closed with a weight difference reads neutral on the board. */
const tradeTone = (tr: HedgeTradeView): StatusDotTone =>
  tr.state === 'SETTLED' && tr.goldLeg.discrepancyQty && tr.goldLeg.discrepancyQty !== '0'
    ? 'neutral'
    : TRADE_TONE[tr.state];

function tradeState(tr: HedgeTradeView, unit: CounterpartyView['unit']): string {
  if (tr.state === 'OPEN') return t(`admin.hedge.gold.${tr.goldLeg.state}`);
  const d = tr.goldLeg.discrepancyQty;
  if (tr.state === 'SETTLED' && d && d !== '0' && unit === 'XAU750_MG') {
    const abs = BigInt(d) < 0n ? -BigInt(d) : BigInt(d);
    return fillMessage(t('admin.counterparties.settledDiff'), { qty: gramsShort(abs) });
  }
  return t(`admin.hedge.state.${tr.state}`);
}

/** Delay as days with one decimal (display only). */
function delayDays(hours: number): string {
  const tenths = Math.floor((hours * 10) / 24);
  return fillMessage(t('admin.counterparties.daysN'), {
    n: toPersianDigits(`${Math.floor(tenths / 10)}${tenths % 10 ? `٫${tenths % 10}` : ''}`),
  });
}

function Detail({ id, onFlash }: { id: string; onFlash: (m: string) => void }) {
  const q = useStaffQuery<{ counterparty: CounterpartyDetail }>(
    [...CP_KEY, 'detail', id],
    `/v1/staff/counterparties/${id}`,
  );
  const [dialog, setDialog] = useState<'terms' | 'suspend' | null>(null);
  const c = q.data?.counterparty;
  if (q.isPending) return <TableSkeleton />;
  if (q.isError || !c) return <LoadError error={q.error} />;
  const gold = c.unit === 'XAU750_MG';
  const suspended = c.status === 'SUSPENDED';
  return (
    <div className="adm-cp__grid">
      <AdmCard
        titleId="cp-d"
        title={c.name}
        caption={fillMessage(t('admin.counterparties.since'), {
          type: t(`admin.counterparties.type.${c.type}`),
          when: formatTehranJalali(new Date(c.createdAt), 'MMMM yyyy'),
        })}
      >
        <div className="adm-card__body">
          <dl className="adm-glance">
            <Glance label={t('admin.counterparties.fillRate')}>
              {formatFeePercent(BigInt(c.metrics.fillRatePpm))}
            </Glance>
            <Glance label={t('admin.counterparties.avgDelay')}>
              {delayDays(c.metrics.avgDelayHours)}
            </Glance>
            <Glance label={t('admin.counterparties.assayDiffRate')}>
              {formatFeePercent(BigInt(c.metrics.assayDiffRatePpm))}
            </Glance>
            {gold ? (
              <Glance label={t('admin.counterparties.tolerance')}>
                {fillMessage(t('admin.counterparties.tolerancePer'), {
                  g: gramsShort(c.weightToleranceMgPer100g),
                })}
              </Glance>
            ) : null}
            <Glance label={t('admin.counterparties.openReceivable')}>
              {c.openReceivableQty === '0' ? '—' : shortQty(c.unit, c.openReceivableQty)}
            </Glance>
            <Glance label={t('admin.counterparties.openCashPayable')}>
              {c.openCashPayableIrr === '0'
                ? '—'
                : `${formatTomanFromRial(c.openCashPayableIrr)} ${t('common.toman')}`}
            </Glance>
            <Glance label={t('admin.counterparties.col.credit')}>
              {creditLong(c.creditLimitIrr)}
            </Glance>
          </dl>
          {c.pendingApprovals.length > 0 ? (
            <Alert tone="warning" title={t('admin.counterparties.pendingApproval')} />
          ) : null}
          <div className="adm-cp__acts">
            <button
              type="button"
              className="adm-btn adm-btn--secondary"
              onClick={() => setDialog('terms')}
            >
              <I.PencilIcon size={18} />
              {t('admin.counterparties.editTerms')}
            </button>
            <button
              type="button"
              className={`adm-btn ${suspended ? 'adm-btn--secondary' : 'adm-btn--danger-soft'}`}
              onClick={() => setDialog('suspend')}
            >
              <I.BlockIcon size={18} />
              {t(suspended ? 'admin.counterparties.reactivate' : 'admin.counterparties.suspend')}
            </button>
          </div>
        </div>
      </AdmCard>
      <AdmCard titleId="cp-t" title={t('admin.counterparties.recentTrades')} flushTable>
        <table
          className="adm-tbl adm-cp__trades"
          aria-label={t('admin.counterparties.recentTrades')}
        >
          <thead>
            <tr>
              <th scope="col">{t('admin.hedge.col.code')}</th>
              <th scope="col">{t('admin.hedge.col.side')}</th>
              <th scope="col">{t('admin.hedge.col.quantity')}</th>
              <th scope="col">{t('admin.hedge.col.status')}</th>
            </tr>
          </thead>
          <tbody>
            {c.recentTrades.map((tr) => (
              <tr key={tr.id}>
                <td>
                  <bdi>{toPersianDigits(tr.humanCode)}</bdi>
                </td>
                <td>{t(`admin.counterparties.side.${tr.side}`)}</td>
                <td>{shortQty(c.unit, tr.quantity)}</td>
                <td>
                  <StatusDot tone={tradeTone(tr)}>{tradeState(tr, c.unit)}</StatusDot>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {c.recentTrades.length === 0 ? (
          <p className="adm-empty adm-card__body">{t('common.empty')}</p>
        ) : null}
      </AdmCard>
      {dialog === 'terms' ? (
        <TermsDialog c={c} onClose={() => setDialog(null)} onFlash={onFlash} />
      ) : null}
      {dialog === 'suspend' ? (
        <SuspendDialog
          c={c}
          onClose={() => setDialog(null)}
          onDone={onFlash}
        />
      ) : null}
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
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

function NumberField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <Field id={id} label={label} {...(hint ? { hint } : {})}>
      <input
        id={id}
        dir="ltr"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
      />
    </Field>
  );
}

function ModeField({
  value,
  onChange,
}: {
  value: SettlementTerms['mode'];
  onChange: (m: SettlementTerms['mode']) => void;
}) {
  return (
    <Field id="cp-mode" label={t('admin.counterparties.col.terms')}>
      <select
        id="cp-mode"
        value={value}
        onChange={(e) => onChange(e.target.value as SettlementTerms['mode'])}
      >
        {(['PREPAY', 'DVP', 'PAY_AFTER_DELIVERY'] as const).map((m) => (
          <option key={m} value={m}>
            {t(`admin.counterparties.mode.${m}`)}
          </option>
        ))}
      </select>
    </Field>
  );
}

function TermsDialog({
  c,
  onClose,
  onFlash,
}: {
  c: CounterpartyDetail;
  onClose: () => void;
  onFlash: (m: string) => void;
}) {
  const rule = useRuleText();
  const save = useStaffAction(CP_KEY);
  const credit = useStaffAction(CP_KEY);
  const [mode, setMode] = useState(c.settlementTerms.mode);
  const [days, setDays] = useState(String(c.settlementTerms.settlementDays));
  const [fee, setFee] = useState(String(c.settlementTerms.feePpm));
  const [minLot, setMinLot] = useState(c.minLot);
  const [maxLot, setMaxLot] = useState(c.maxLot);
  const [tolerance, setTolerance] = useState(c.weightToleranceMgPer100g);
  const [limit, setLimit] = useState('');
  const [reason, setReason] = useState('');
  const terms = { mode, settlementDays: Number(days || '0'), feePpm: Number(fee || '0') };
  const changed =
    mode !== c.settlementTerms.mode ||
    terms.settlementDays !== c.settlementTerms.settlementDays ||
    terms.feePpm !== c.settlementTerms.feePpm ||
    minLot !== c.minLot ||
    maxLot !== c.maxLot ||
    tolerance !== c.weightToleranceMgPer100g;
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={`${t('admin.counterparties.editTerms')} · ${c.name}`}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={
              save.busy || !changed || days === '' || fee === '' || minLot === '' || maxLot === ''
            }
            onClick={async () => {
              const body = {
                expectedVersion: c.version,
                settlementTerms: terms,
                minLot,
                maxLot,
                ...(c.unit === 'XAU750_MG' ? { weightToleranceMgPer100g: tolerance || '0' } : {}),
              };
              if ((await save.run(`/v1/staff/counterparties/${c.id}`, body, 'PATCH')) === null)
                return;
              onClose();
              onFlash(t('admin.counterparties.saved'));
            }}
          >
            {t('admin.counterparties.saveTerms')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <ModeField value={mode} onChange={setMode} />
        <div className="adm-cp__pair">
          <NumberField
            id="cp-days"
            label={t('admin.counterparties.form.days')}
            value={days}
            onChange={setDays}
          />
          <NumberField
            id="cp-fee"
            label={t('admin.counterparties.form.feePpm')}
            value={fee}
            onChange={setFee}
          />
        </div>
        <div className="adm-cp__pair">
          <NumberField
            id="cp-min"
            label={t('admin.counterparties.form.minLot')}
            value={minLot}
            onChange={setMinLot}
          />
          <NumberField
            id="cp-max"
            label={t('admin.counterparties.form.maxLot')}
            value={maxLot}
            onChange={setMaxLot}
          />
        </div>
        {c.unit === 'XAU750_MG' ? (
          <NumberField
            id="cp-tol"
            label={t('admin.counterparties.form.toleranceMg')}
            value={tolerance}
            onChange={setTolerance}
          />
        ) : null}
        {save.error ? <Alert tone="danger" title={save.error} /> : null}
        <div className="adm-cp__credit">
          <p className="adm-field__label">{`${t('admin.counterparties.changeCredit')} · ${t('admin.counterparties.now')} ${creditLong(c.creditLimitIrr)}`}</p>
          <NumberField
            id="cp-credit"
            label={t('admin.counterparties.form.creditToman')}
            value={limit}
            onChange={setLimit}
            hint={rule('admin.counterparties.creditHint')}
          />
          <div className="adm-field">
            <label htmlFor="cp-reason" className="adm-field__label">
              {t('admin.counterparties.reason')}
            </label>
            <textarea
              id="cp-reason"
              className="adm-textarea"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="adm-btn adm-btn--secondary"
            disabled={credit.busy || limit === '' || reason.trim() === ''}
            onClick={async () => {
              const res = await credit.run(`/v1/staff/counterparties/${c.id}/credit`, {
                creditLimitIrr: tomanToRialString(limit),
                reason: reason.trim(),
              });
              if (res === null) return;
              onClose();
              onFlash(sentOrApplied(res, 'admin.counterparties.sentForSecond'));
            }}
          >
            {rule('admin.counterparties.saveForSecond')}
          </button>
          {credit.error ? <Alert tone="danger" title={credit.error} /> : null}
        </div>
      </div>
    </Dialog>
  );
}

function SuspendDialog({
  c,
  onClose,
  onDone,
}: {
  c: CounterpartyDetail;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const rule = useRuleText();
  const action = useStaffAction(CP_KEY);
  const [reason, setReason] = useState('');
  const suspended = c.status === 'SUSPENDED';
  const label = t(suspended ? 'admin.counterparties.reactivate' : 'admin.counterparties.suspend');
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={`${label} · ${c.name}`}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`adm-btn ${suspended ? 'adm-btn--primary' : 'adm-btn--danger'}`}
            disabled={action.busy || reason.trim() === ''}
            onClick={async () => {
              const res = await action.run(
                `/v1/staff/counterparties/${c.id}/${suspended ? 'reactivate' : 'suspend'}`,
                { reason: reason.trim() },
              );
              if (res === null) return;
              onClose();
              onDone(sentOrApplied(res, 'admin.counterparties.sentForSecond'));
            }}
          >
            {rule('admin.counterparties.saveForSecond')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">
          {rule(
            suspended ? 'admin.counterparties.reactivateText' : 'admin.counterparties.suspendText',
          )}
        </p>
        <div className="adm-field">
          <label htmlFor="cp-sreason" className="adm-field__label">
            {t('admin.counterparties.reason')}
          </label>
          <textarea
            id="cp-sreason"
            className="adm-textarea"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

function CreateDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const rule = useRuleText();
  const action = useStaffAction(CP_KEY);
  const [name, setName] = useState('');
  const [type, setType] = useState<CounterpartyType>('WHOLESALE');
  const [mode, setMode] = useState<SettlementTerms['mode']>('PREPAY');
  const [days, setDays] = useState('1');
  const [fee, setFee] = useState('0');
  const [minLot, setMinLot] = useState('');
  const [maxLot, setMaxLot] = useState('');
  const [tolerance, setTolerance] = useState('0');
  const [credit, setCredit] = useState('');
  const valid = name.trim() !== '' && minLot !== '' && maxLot !== '' && days !== '' && fee !== '';
  const body = {
    name: name.trim(),
    type,
    settlementTerms: { mode, settlementDays: Number(days || '0'), feePpm: Number(fee || '0') },
    minLot,
    maxLot,
    weightToleranceMgPer100g: tolerance || '0',
    ...(credit ? { creditLimitIrr: tomanToRialString(credit) } : {}),
  };
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={t('admin.counterparties.add')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={action.busy || !valid}
            onClick={async () => {
              if ((await action.run('/v1/staff/counterparties', body)) === null) return;
              onClose();
              onDone();
            }}
          >
            {t('admin.counterparties.add')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <Field id="cp-name" label={t('admin.counterparties.form.name')}>
          <input
            id="cp-name"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field id="cp-type" label={t('admin.counterparties.typeLabel')}>
          <select
            id="cp-type"
            value={type}
            onChange={(e) => setType(e.target.value as CounterpartyType)}
          >
            {COUNTERPARTY_TYPES.map((k) => (
              <option key={k} value={k}>
                {t(`admin.counterparties.type.${k}`)}
              </option>
            ))}
          </select>
        </Field>
        <ModeField value={mode} onChange={setMode} />
        <div className="adm-cp__pair">
          <NumberField
            id="cp-ndays"
            label={t('admin.counterparties.form.days')}
            value={days}
            onChange={setDays}
          />
          <NumberField
            id="cp-nfee"
            label={t('admin.counterparties.form.feePpm')}
            value={fee}
            onChange={setFee}
          />
        </div>
        <div className="adm-cp__pair">
          <NumberField
            id="cp-nmin"
            label={t('admin.counterparties.form.minLot')}
            value={minLot}
            onChange={setMinLot}
          />
          <NumberField
            id="cp-nmax"
            label={t('admin.counterparties.form.maxLot')}
            value={maxLot}
            onChange={setMaxLot}
          />
        </div>
        {type === 'COIN' ? null : (
          <NumberField
            id="cp-ntol"
            label={t('admin.counterparties.form.toleranceMg')}
            value={tolerance}
            onChange={setTolerance}
          />
        )}
        <NumberField
          id="cp-ncredit"
          label={t('admin.counterparties.form.creditToman')}
          value={credit}
          onChange={setCredit}
          hint={rule('admin.counterparties.creditHint')}
        />
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}
