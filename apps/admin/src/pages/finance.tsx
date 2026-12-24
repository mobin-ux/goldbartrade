import type {
  FinanceView,
  JournalView,
  SegregationView,
  TreasuryPoliciesView,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatFeePercent,
  formatGramsFromMg,
  formatGramsGrouped,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  normaliseDigits,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useState } from 'react';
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
} from './common.js';
import { saveCsv } from './csv.js';
import { addDays, jalali, jalaliMonthStart, tehranToday } from './jalali.js';
import { Glance, OrderCard } from './orders.js';
import { gramsShort } from './treasury.js';

/** Every finance query sits under this prefix, so a policy change refreshes the whole screen. */
const KEY = ['staff-finance'] as const;
type MetalUnit = 'XAU750_MG' | 'EMAMI_PC';

// ---------------------------------------------------------------------------
// Periods: whole Jalali months in Tehran (P5-28 c)
// ---------------------------------------------------------------------------

const monthName = (date: string): string => jalali(date, 'MMMM yyyy');
export { jalaliMonthStart };

export interface Period {
  id: 'current' | 'previous' | 'quarter';
  from: string;
  to: string;
  label: string;
}

/** The design's three periods: this month to today, last month, the last three months. */
export function financePeriods(today: string): Period[] {
  const current = jalaliMonthStart(today);
  const previous = jalaliMonthStart(addDays(current, -1));
  const third = jalaliMonthStart(addDays(previous, -1));
  return [
    {
      id: 'current',
      from: current,
      to: today,
      label: `${monthName(current)} ${t('admin.finance.toToday')}`,
    },
    { id: 'previous', from: previous, to: addDays(current, -1), label: monthName(previous) },
    { id: 'quarter', from: third, to: today, label: t('admin.finance.lastThreeMonths') },
  ];
}

// ---------------------------------------------------------------------------
// Formatting (signed; rounding of money stays in the API and @sharghi/money)
// ---------------------------------------------------------------------------

const MILLION_IRR = 10_000_000n;
const abs = (v: bigint): bigint => (v < 0n ? -v : v);
const sign = (v: bigint): string => (v < 0n ? '−' : '');
const tomanText = (irr: string): string =>
  `${sign(BigInt(irr))}${formatTomanFromRial(abs(BigInt(irr)))} ${t('admin.finance.toman')}`;
const gramsText = (mg: string): string =>
  `${sign(BigInt(mg))}${formatGramsFromMg(abs(BigInt(mg)))} ${t('admin.finance.grams')}`;
const metalText = (unit: MetalUnit, q: string): string =>
  unit === 'XAU750_MG'
    ? gramsText(q)
    : `${sign(BigInt(q))}${toPersianDigits(abs(BigInt(q)).toString())} ${tDynamic('admin.reconcile.unit.EMAMI_PC')}`;

/** Whole millions as the boards write them ("۱٬۹۲۰ میلیون"), anything else in full Toman. */
function millions(irr: string): { value: string; unit: string } {
  const v = BigInt(irr);
  if (v !== 0n && abs(v) % MILLION_IRR === 0n)
    return {
      value: `${sign(v)}${formatToman(abs(v) / MILLION_IRR)}`,
      unit: t('admin.finance.millionToman'),
    };
  return { value: `${sign(v)}${formatTomanFromRial(abs(v))}`, unit: t('admin.finance.toman') };
}
const millionsText = (irr: string): string => {
  const m = millions(irr);
  return `${m.value} ${m.unit}`;
};

/** A share of the income in ppm (display only; negative parts count as nothing). */
const sharePpm = (part: string, total: bigint): bigint | null =>
  total > 0n ? (BigInt(part) > 0n ? (BigInt(part) * 1_000_000n) / total : 0n) : null;
/** "۵۲٪" from 10% up, "۱٫۴٪" below it (display only, truncated). */
const shareText = (ppm: bigint | null): string =>
  ppm === null ? '—' : formatFeePercent(ppm - (ppm % (ppm >= 100_000n ? 10_000n : 1_000n)));

function journalLabel(type: string): string {
  if (type.startsWith('REVERSAL:'))
    return `${t('admin.finance.reversal')} ${journalLabel(type.slice('REVERSAL:'.length))}`;
  const key = `admin.finance.journal.${type}`;
  const label = tDynamic(key);
  return label === key ? type : label;
}

function journalAmount(j: JournalView): string {
  const irr = j.debits.find((d) => d.unit === 'IRR');
  if (irr) return tomanText(irr.amount);
  const metal = j.debits[0];
  return metal ? metalText(metal.unit as MetalUnit, metal.amount) : '—';
}

/** The board's description: the journal type, then the metal it moved when it also moved money. */
function journalText(j: JournalView): string {
  const metal = j.debits.find((d) => d.unit !== 'IRR');
  const hasMoney = j.debits.some((d) => d.unit === 'IRR');
  if (!metal || !hasMoney) return journalLabel(j.type);
  const q =
    metal.unit === 'XAU750_MG'
      ? `${gramsShort(metal.amount)} ${t('admin.finance.grams')}`
      : metalText(metal.unit as MetalUnit, metal.amount);
  return `${journalLabel(j.type)} · ${q}`;
}

function actorText(j: JournalView): string {
  if (j.actorType === 'staff') return j.actorName ?? '—';
  return j.actorType === 'customer'
    ? t('admin.finance.actor.customer')
    : t('admin.finance.actor.system');
}

const journalTime = (iso: string, today: string): string => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date(iso));
  return formatTehranJalali(new Date(iso), day === today ? 'HH:mm' : 'd MMMM HH:mm');
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function FinancePage() {
  const periods = financePeriods(tehranToday());
  const [periodId, setPeriodId] = useState<Period['id']>('current');
  const period = periods.find((p) => p.id === periodId)!;
  const finance = useStaffQuery<{ finance: FinanceView }>(
    [...KEY, 'view', period.from, period.to],
    `/v1/staff/finance?from=${period.from}&to=${period.to}`,
  );
  const flash = useFlash();
  return (
    <>
      <AdmPageHead title={t('admin.finance')} subtitle={t('admin.finance.intro')}>
        <div className="adm-inp adm-fin__period">
          <select
            aria-label={t('admin.finance.period')}
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value as Period['id'])}
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <ExportButton period={period} />
      </AdmPageHead>
      {finance.isPending ? (
        <TableSkeleton />
      ) : finance.isError ? (
        <LoadError error={finance.error} />
      ) : (
        <Kpis f={finance.data.finance} period={period} />
      )}
      <div className="adm-fin__grid">
        <div className="adm-fin__stack">
          {finance.data ? <Sources f={finance.data.finance} /> : null}
          <Journals />
          {finance.data ? <WacCard wac={finance.data.finance.wac} /> : null}
        </div>
        <div className="adm-fin__stack">
          <PolicyCards onFlash={flash.show} />
          <SegregationCard />
        </div>
      </div>
      <Flash message={flash.message} />
    </>
  );
}

function ExportButton({ period }: { period: Period }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download(): Promise<void> {
    setBusy(true);
    setFailed(false);
    try {
      await saveCsv(
        `/v1/staff/finance/export?from=${period.from}&to=${period.to}`,
        `ledger-${period.from}-${period.to}.csv`,
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="adm-btn adm-btn--secondary"
        disabled={busy}
        onClick={() => void download()}
      >
        <I.DownloadIcon size={18} />
        {t('admin.finance.export')}
      </button>
      {failed ? <Alert tone="danger" title={t('common.error')} /> : null}
    </>
  );
}

function Kpis({ f, period }: { f: FinanceView; period: Period }) {
  const income =
    BigInt(f.income.spreadIrr) +
    BigInt(f.income.commissionIrr) +
    BigInt(f.income.deliveryFeesIrr) +
    BigInt(f.income.counterpartyImprovementIrr);
  const kpi = (irr: string) => millions(irr);
  const grams = (mg: string): string => `${sign(BigInt(mg))}${formatGramsGrouped(abs(BigInt(mg)))}`;
  const startLabel =
    period.id === 'quarter'
      ? t('admin.finance.kpi.companyGoldStart')
      : fillMessage(t('admin.finance.kpi.startOf'), { month: jalali(period.from, 'MMMM') });
  return (
    <>
      <div className="adm-fin__kpis">
        <OrderCard
          label={t('admin.finance.kpi.spread')}
          {...kpi(f.income.spreadIrr)}
          hint={fillMessage(t('admin.finance.kpi.spreadHint'), {
            from: jalali(period.from, 'd MMMM'),
            share: shareText(sharePpm(f.income.spreadIrr, income)),
          })}
        />
        <OrderCard
          label={t('admin.finance.kpi.commission')}
          {...kpi(f.income.commissionIrr)}
          hint={t('admin.finance.kpi.commissionHint')}
        />
        <OrderCard
          label={t('admin.finance.kpi.expenses')}
          {...kpi(f.expenses.totalIrr)}
          hint={t('admin.finance.kpi.expensesHint')}
        />
        <OrderCard
          label={t('admin.finance.kpi.net')}
          {...kpi(f.netBeforeTaxIrr)}
          hint={`${t('admin.finance.kpi.taxReserve')} ${t('admin.finance.kpi.taxAwaiting')}`}
        />
      </div>
      <div className="adm-fin__kpis adm-fin__kpis--3">
        <OrderCard
          label={t('admin.finance.kpi.goldEquivalent')}
          value={f.goldEquivalent ? grams(f.goldEquivalent.mg) : '—'}
          {...(f.goldEquivalent ? { unit: t('admin.finance.grams') } : {})}
          hint={
            f.goldEquivalent
              ? t('admin.finance.kpi.goldEquivalentHint')
              : t('admin.finance.kpi.noMid')
          }
        />
        <OrderCard
          label={t('admin.finance.kpi.goldAcquired')}
          value={grams(f.goldAcquiredMg)}
          unit={t('admin.finance.grams')}
          hint={t('admin.finance.kpi.goldAcquiredHint')}
        />
        <OrderCard
          label={t('admin.finance.kpi.companyGold')}
          value={grams(f.companyGoldMg.end)}
          unit={t('admin.finance.grams')}
          hint={`${startLabel} ${gramsText(f.companyGoldMg.start)}`}
        />
      </div>
    </>
  );
}

function SourceRow({ label, value, ppm }: { label: string; value: string; ppm: bigint | null }) {
  const width = ppm === null ? 0 : Number(ppm / 10_000n);
  return (
    <div className="adm-fin__src">
      <div className="adm-fin__src-line">
        <span className="adm-fin__src-label">{label}</span>
        <span className="adm-fin__src-value">{value}</span>
      </div>
      <span className="adm-hdg__meter adm-fin__meter" aria-hidden="true">
        <span className="adm-hdg__meter-fill" style={{ width: `${Math.min(100, width)}%` }} />
      </span>
    </div>
  );
}

function Sources({ f }: { f: FinanceView }) {
  const income =
    BigInt(f.income.spreadIrr) +
    BigInt(f.income.commissionIrr) +
    BigInt(f.income.deliveryFeesIrr) +
    BigInt(f.income.counterpartyImprovementIrr);
  const row = (irr: string) => {
    const ppm = sharePpm(irr, income);
    const m = millions(irr);
    return {
      value: `${m.value} ${m.unit === t('admin.finance.toman') ? m.unit : t('admin.finance.million')} · ${shareText(ppm)}`,
      ppm,
    };
  };
  return (
    <AdmCard titleId="fin-src" title={t('admin.finance.sources')}>
      <div className="adm-card__body adm-fin__sources">
        <SourceRow label={t('admin.finance.source.spread')} {...row(f.income.spreadIrr)} />
        <SourceRow label={t('admin.finance.source.commission')} {...row(f.income.commissionIrr)} />
        <SourceRow
          label={t('admin.finance.source.improvement')}
          {...row(f.income.counterpartyImprovementIrr)}
        />
        <SourceRow label={t('admin.finance.source.delivery')} {...row(f.income.deliveryFeesIrr)} />
        {f.counterpartyFeesIrr !== '0' ? (
          <dl className="adm-glance">
            <Glance label={t('admin.finance.source.counterpartyFees')}>
              {tomanText(f.counterpartyFeesIrr)}
            </Glance>
          </dl>
        ) : null}
        {f.income.hedgesWithoutMid > 0 ? (
          <p className="adm-caption">
            {toPersianDigits(f.income.hedgesWithoutMid)}{' '}
            {t('admin.finance.source.hedgesWithoutMid')}
          </p>
        ) : null}
      </div>
    </AdmCard>
  );
}

function WacCard({ wac }: { wac: FinanceView['wac'] }) {
  return (
    <AdmCard
      titleId="fin-wac"
      title={t('admin.finance.wac')}
      caption={t('admin.finance.wac.readOnly')}
    >
      <div className="adm-card__body adm-fin__wac">
        {wac.units.map((u) => (
          <div key={u.unit} className="adm-fin__wac-unit">
            <p className="adm-fin__wac-title">{tDynamic(`admin.finance.wac.unit.${u.unit}`)}</p>
            <dl className="adm-glance">
              <Glance label={t('admin.finance.wac.position')}>
                {metalText(u.unit, u.quantity)}
              </Glance>
              <Glance label={t('admin.finance.wac.basis')}>{tomanText(u.basisIrr)}</Glance>
              <Glance label={tDynamic(`admin.finance.wac.average.${u.unit}`)}>
                {u.averageCostToman === null
                  ? '—'
                  : `${formatToman(BigInt(u.averageCostToman))} ${t('admin.finance.toman')}`}
              </Glance>
              <Glance label={t('admin.finance.wac.realised')}>{tomanText(u.realisedIrr)}</Glance>
              <Glance label={t('admin.finance.wac.unrealised')}>
                {u.unrealisedIrr === null ? '—' : tomanText(u.unrealisedIrr)}
              </Glance>
            </dl>
            {u.capitalWithoutMid > 0 ? (
              <p className="adm-caption">
                {toPersianDigits(u.capitalWithoutMid)} {t('admin.finance.wac.unpriced')}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </AdmCard>
  );
}

// ---------------------------------------------------------------------------
// Latest journals
// ---------------------------------------------------------------------------

function Journals() {
  const [before, setBefore] = useState<string | null>(null);
  const path = `/v1/staff/ledger/journals?limit=10${before ? `&before=${before}` : ''}`;
  const q = useStaffQuery<{ journals: JournalView[] }>([...KEY, 'journals', before], path);
  const today = tehranToday();
  return (
    <AdmCard
      titleId="fin-journals"
      title={t('admin.finance.journals')}
      actions={<span className="adm-fin__ledger">{t('admin.finance.ledger')}</span>}
      flushTable
    >
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError error={q.error} />
      ) : q.data.journals.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.finance.noJournals')}</p>
      ) : (
        <>
          <div className="adm-hscroll">
            <table className="adm-tbl adm-fin__journals" aria-label={t('admin.finance.journals')}>
              <thead>
                <tr>
                  <th scope="col">{t('admin.finance.col.number')}</th>
                  <th scope="col">{t('admin.finance.col.time')}</th>
                  <th scope="col">{t('admin.finance.col.description')}</th>
                  <th scope="col">{t('admin.finance.col.amount')}</th>
                  <th scope="col">{t('admin.finance.col.actor')}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.journals.map((j) => (
                  <tr key={j.id}>
                    <td>{toPersianDigits(j.number)}</td>
                    <td>{journalTime(j.createdAt, today)}</td>
                    <td>{journalText(j)}</td>
                    <td>{journalAmount(j)}</td>
                    <td>{actorText(j)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {q.data.journals.length === 10 ? (
            <div className="adm-fin__more">
              <button
                type="button"
                className="adm-btn adm-btn--secondary adm-btn--sm"
                onClick={() => setBefore(q.data.journals[9]!.number)}
              >
                {t('admin.finance.older')}
              </button>
            </div>
          ) : null}
        </>
      )}
    </AdmCard>
  );
}

// ---------------------------------------------------------------------------
// Profit-to-gold (disabled, P5-13) and treasury policies (P5-30)
// ---------------------------------------------------------------------------

function PolicyCards({ onFlash }: { onFlash: (m: string) => void }) {
  const q = useStaffQuery<{ policies: TreasuryPoliciesView }>(
    [...KEY, 'policies'],
    '/v1/staff/treasury/policies',
  );
  const me = useStaffQuery<{ staff: { permissions: string[] } }>(['staff-me'], '/v1/staff/auth/me');
  const [editing, setEditing] = useState(false);
  if (q.isPending) return <TableSkeleton />;
  if (q.isError) return <LoadError error={q.error} />;
  const p = q.data.policies;
  const canEdit = me.data?.staff.permissions.includes('settings_staff') ?? false;
  const nextMonth = jalaliMonthStart(addDays(jalaliMonthStart(tehranToday()), 40));
  return (
    <>
      <AdmCard titleId="fin-ptg" title={t('admin.finance.profitToGold')}>
        <div className="adm-card__body">
          <dl className="adm-glance">
            <Glance
              label={t('admin.finance.profitToGold.rule')}
            >{`${formatFeePercent(p.profitToGoldPpm)} ${t('admin.finance.profitToGold.ruleText')}`}</Glance>
            <Glance
              label={t('admin.finance.profitToGold.period')}
            >{`${t('admin.finance.profitToGold.monthly')} · ${jalali(nextMonth, 'd MMMM')}`}</Glance>
            <Glance label={t('admin.finance.profitToGold.amount')}>
              {t('admin.finance.profitToGold.amountAwaiting')}
            </Glance>
            <Glance label={t('admin.finance.profitToGold.proposal')}>—</Glance>
          </dl>
          <p className="adm-caption">{t('admin.finance.profitToGold.note')}</p>
          <button
            type="button"
            className="adm-btn adm-btn--primary adm-fin__wide"
            disabled={p.taxRatePpm === null}
            title={p.taxRatePpm === null ? t('admin.finance.profitToGold.disabled') : undefined}
          >
            <I.ReportsIcon size={18} />
            {t('admin.finance.profitToGold.create')}
          </button>
        </div>
      </AdmCard>
      <AdmCard
        titleId="fin-policies"
        title={t('admin.finance.policies')}
        actions={
          p.pending.length > 0 ? (
            <StatusDot tone="warning">{t('admin.finance.policies.pending')}</StatusDot>
          ) : canEdit ? (
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-btn--sm adm-fin__edit"
              onClick={() => setEditing(true)}
            >
              {t('admin.finance.policies.edit')}
            </button>
          ) : null
        }
      >
        <div className="adm-card__body">
          <dl className="adm-glance">
            <Glance label={t('admin.finance.policies.minGold')}>
              {gramsText(p.minCompanyGoldMg)}
            </Glance>
            <Glance
              label={t('admin.finance.policies.target')}
            >{`${formatGramsFromMg(BigInt(p.targetMg))} ± ${gramsShort(p.bandMg)} ${t('admin.finance.grams')}`}</Glance>
            <Glance label={t('admin.finance.policies.freeLiquidity')}>
              {BigInt(p.freeLiquidityToman) % 1_000_000n === 0n && p.freeLiquidityToman !== '0'
                ? fillMessage(t('admin.counterparties.millionToman'), {
                    n: formatToman(BigInt(p.freeLiquidityToman) / 1_000_000n),
                  })
                : `${formatToman(BigInt(p.freeLiquidityToman))} ${t('admin.finance.toman')}`}
            </Glance>
            <Glance label={t('admin.finance.policies.surplus')}>
              {t('admin.finance.policies.surplusRule')}
            </Glance>
          </dl>
        </div>
      </AdmCard>
      {editing ? (
        <PolicyEditor
          policies={p}
          onClose={() => setEditing(false)}
          onDone={onFlash}
        />
      ) : null}
    </>
  );
}

const POLICY_FIELDS = [
  'minCompanyGoldMg',
  'freeLiquidityToman',
  'profitToGoldPpm',
  'targetMg',
  'bandMg',
] as const;
type PolicyField = (typeof POLICY_FIELDS)[number];

function PolicyEditor({
  policies,
  onClose,
  onDone,
}: {
  policies: TreasuryPoliciesView;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const rule = useRuleText();
  const action = useStaffAction(KEY);
  const initial = Object.fromEntries(POLICY_FIELDS.map((k) => [k, policies[k]])) as Record<
    PolicyField,
    string
  >;
  const [values, setValues] = useState(initial);
  const valid = POLICY_FIELDS.every((k) => /^(0|[1-9][0-9]*)$/.test(values[k]));
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={t('admin.finance.policies')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={action.busy || !valid}
            onClick={() =>
              void action.run('/v1/staff/treasury/policies', values).then((res) => {
                if (res === null) return;
                onClose();
                onDone(sentOrApplied(res, 'admin.finance.policies.sent'));
              })
            }
          >
            {rule('admin.finance.policies.submit')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.finance.policies.editHint')}</p>
        {POLICY_FIELDS.map((k) => (
          <div key={k} className="adm-field">
            <label htmlFor={`fin-${k}`} className="adm-field__label">
              {tDynamic(`admin.finance.policies.field.${k}`)}
            </label>
            <div className="adm-inp">
              <input
                id={`fin-${k}`}
                dir="ltr"
                inputMode="numeric"
                value={values[k]}
                onChange={(e) =>
                  setValues((s) => ({
                    ...s,
                    [k]: normaliseDigits(e.target.value).replace(/[^0-9]/g, ''),
                  }))
                }
              />
            </div>
          </div>
        ))}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

function SegregationCard() {
  const q = useStaffQuery<{ segregation: SegregationView }>(
    [...KEY, 'segregation'],
    '/v1/staff/treasury/segregation',
  );
  if (q.isPending) return <TableSkeleton />;
  if (q.isError) return <LoadError error={q.error} />;
  const s = q.data.segregation;
  return (
    <AdmCard titleId="fin-seg" title={t('admin.finance.segregation')}>
      <div className="adm-card__body">
        <dl className="adm-glance">
          <Glance label={t('admin.finance.segregation.customerFunds')}>
            {millionsText(s.customerFundsBankIrr)}
          </Glance>
          <Glance label={t('admin.finance.segregation.liabilities')}>
            {millionsText(s.customerLiabilitiesIrr)}
          </Glance>
          <Glance label={t('admin.finance.segregation.operating')}>
            {millionsText(s.operatingBankIrr)}
          </Glance>
        </dl>
        <p className="adm-caption">{t('admin.finance.segregation.blocked')}</p>
      </div>
    </AdmCard>
  );
}
