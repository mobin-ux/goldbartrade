import type { FinanceView, JournalView, SegregationView, TreasuryPoliciesView } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatTehranJalali, formatToman, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, Dialog, SummaryRow, TextField } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';
import { staffText, useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, LoadError, TableSkeleton } from './common.js';

/** Every finance query sits under this prefix, so a policy change refreshes the whole screen. */
const KEY = ['staff-finance'] as const;
const BOM = String.fromCharCode(0xfeff);
const LEADING_BOM = new RegExp(`^${BOM}`);
type MetalUnit = 'XAU750_MG' | 'EMAMI_PC';

// ---------------------------------------------------------------------------
// Periods: whole Jalali months in Tehran (P5-28 c)
// ---------------------------------------------------------------------------

const tehranToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const atNoon = (date: string): Date => new Date(`${date}T12:00:00+03:30`);
const jalaliDayOfMonth = (date: string): number => Number(normaliseDigits(formatTehranJalali(atNoon(date), 'd')));
const monthName = (date: string): string => formatTehranJalali(atNoon(date), 'MMMM yyyy');

/** The first day of the Jalali month that holds `date`. */
export function jalaliMonthStart(date: string): string {
  let d = date;
  for (let i = 0; i < 31 && jalaliDayOfMonth(d) !== 1; i += 1) d = addDays(d, -1);
  return d;
}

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
    { id: 'current', from: current, to: today, label: `${monthName(current)} ${t('admin.finance.toToday')}` },
    { id: 'previous', from: previous, to: addDays(current, -1), label: monthName(previous) },
    { id: 'quarter', from: third, to: today, label: t('admin.finance.lastThreeMonths') },
  ];
}

// ---------------------------------------------------------------------------
// Formatting (signed; rounding of money stays in the API and @sharghi/money)
// ---------------------------------------------------------------------------

const abs = (v: bigint): bigint => (v < 0n ? -v : v);
const sign = (v: bigint): string => (v < 0n ? '−' : '');
const tomanText = (irr: string): string => `${sign(BigInt(irr))}${formatTomanFromRial(abs(BigInt(irr)))} ${t('admin.finance.toman')}`;
const gramsText = (mg: string): string => `${sign(BigInt(mg))}${formatGramsFromMg(abs(BigInt(mg)))} ${t('admin.finance.grams')}`;
const metalText = (unit: MetalUnit, q: string): string =>
  unit === 'XAU750_MG' ? gramsText(q) : `${sign(BigInt(q))}${toPersianDigits(abs(BigInt(q)).toString())} ${tDynamic('admin.reconcile.unit.EMAMI_PC')}`;
const shareOf = (part: string, total: bigint): string => (total > 0n ? formatPpmPercent((BigInt(part) * 1_000_000n) / total) : '—');

function journalLabel(type: string): string {
  if (type.startsWith('REVERSAL:')) return `${t('admin.finance.reversal')} ${journalLabel(type.slice('REVERSAL:'.length))}`;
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

function actorText(j: JournalView): string {
  if (j.actorType === 'staff') return j.actorName ?? '—';
  return j.actorType === 'customer' ? t('admin.finance.actor.customer') : t('admin.finance.actor.system');
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function FinancePage() {
  const periods = financePeriods(tehranToday());
  const [periodId, setPeriodId] = useState<Period['id']>('current');
  const period = periods.find((p) => p.id === periodId)!;
  const finance = useStaffQuery<{ finance: FinanceView }>([...KEY, 'view', period.from, period.to], `/v1/staff/finance?from=${period.from}&to=${period.to}`);

  const actions = (
    <div className="admin__actions finance__head-actions">
      <div className="finance__periods" role="group" aria-label={t('admin.finance')}>
        {periods.map((p) => (
          <Button key={p.id} size="sm" variant={p.id === periodId ? 'tonal' : 'secondary'} onPress={() => setPeriodId(p.id)}>
            {p.label}
          </Button>
        ))}
      </div>
      <ExportButton period={period} />
    </div>
  );

  return (
    <AdminPage title={t('admin.finance')} actions={actions}>
      <p className="sg-t-body admin__muted">{t('admin.finance.intro')}</p>
      {finance.isPending ? <TableSkeleton /> : finance.isError ? <LoadError /> : <FinanceBody f={finance.data.finance} />}
      <div className="admin__grid">
        <Journals />
        <div className="admin__stack">
          <PolicyCards />
          <SegregationCard />
        </div>
      </div>
    </AdminPage>
  );
}

function ExportButton({ period }: { period: Period }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download(): Promise<void> {
    setBusy(true);
    setFailed(false);
    try {
      const csv = await staffText(`/v1/staff/finance/export?from=${period.from}&to=${period.to}`);
      // the BOM keeps Persian readable in Excel; fetch drops it while decoding
      const url = URL.createObjectURL(new Blob([BOM + csv.replace(LEADING_BOM, '')], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `ledger-${period.from}-${period.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button size="sm" variant="primary" loading={busy} isDisabled={busy} onPress={() => void download()}>
        {t('admin.finance.export')}
      </Button>
      {failed ? <Alert tone="danger" title={t('common.error')} /> : null}
    </>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: ReactNode }) {
  return (
    <section className="admin__panel finance__kpi">
      <span className="sg-t-caption admin__muted">{label}</span>
      <strong className="sg-t-title finance__num">{value}</strong>
      <span className="sg-t-caption admin__muted">{hint}</span>
    </section>
  );
}

function FinanceBody({ f }: { f: FinanceView }) {
  const income = BigInt(f.income.spreadIrr) + BigInt(f.income.commissionIrr) + BigInt(f.income.counterpartyImprovementIrr);
  return (
    <div className="admin__stack">
      <div className="finance__kpis">
        <Kpi label={t('admin.finance.kpi.spread')} value={tomanText(f.income.spreadIrr)} hint={`${shareOf(f.income.spreadIrr, income)} ${t('admin.finance.kpi.ofIncome')}`} />
        <Kpi label={t('admin.finance.kpi.commission')} value={tomanText(f.income.commissionIrr)} hint={t('admin.finance.kpi.commissionHint')} />
        <Kpi label={t('admin.finance.kpi.expenses')} value={tomanText(f.expenses.totalIrr)} hint={t('admin.finance.kpi.expensesHint')} />
        <Kpi label={t('admin.finance.kpi.net')} value={tomanText(f.netBeforeTaxIrr)} hint={`${t('admin.finance.kpi.taxReserve')} ${t('admin.finance.kpi.taxAwaiting')}`} />
        <Kpi
          label={t('admin.finance.kpi.goldEquivalent')}
          value={f.goldEquivalent ? gramsText(f.goldEquivalent.mg) : '—'}
          hint={f.goldEquivalent ? t('admin.finance.kpi.goldEquivalentHint') : t('admin.finance.kpi.noMid')}
        />
        <Kpi label={t('admin.finance.kpi.goldAcquired')} value={gramsText(f.goldAcquiredMg)} hint={t('admin.finance.kpi.goldAcquiredHint')} />
        <Kpi label={t('admin.finance.kpi.companyGold')} value={gramsText(f.companyGoldMg.end)} hint={`${t('admin.finance.kpi.companyGoldStart')} ${gramsText(f.companyGoldMg.start)}`} />
      </div>
      <div className="admin__grid">
        <section className="admin__panel">
          <h2 className="sg-t-body-strong">{t('admin.finance.sources')}</h2>
          <SummaryRow label={t('admin.finance.source.spread')} value={`${tomanText(f.income.spreadIrr)} · ${shareOf(f.income.spreadIrr, income)}`} />
          <SummaryRow label={t('admin.finance.source.commission')} value={`${tomanText(f.income.commissionIrr)} · ${shareOf(f.income.commissionIrr, income)}`} divider />
          <SummaryRow
            label={t('admin.finance.source.improvement')}
            value={`${tomanText(f.income.counterpartyImprovementIrr)} · ${shareOf(f.income.counterpartyImprovementIrr, income)}`}
            divider
          />
          <SummaryRow label={t('admin.finance.source.delivery')} value={t('admin.finance.source.deliveryAwaiting')} divider />
          <SummaryRow label={t('admin.finance.source.counterpartyFees')} value={tomanText(f.counterpartyFeesIrr)} divider />
          {f.income.hedgesWithoutMid > 0 ? (
            <span className="sg-t-caption admin__muted">
              {toPersianDigits(f.income.hedgesWithoutMid)} {t('admin.finance.source.hedgesWithoutMid')}
            </span>
          ) : null}
        </section>
        <WacCard wac={f.wac} />
      </div>
    </div>
  );
}

function WacCard({ wac }: { wac: FinanceView['wac'] }) {
  return (
    <section className="admin__panel">
      <h2 className="sg-t-body-strong">{t('admin.finance.wac')}</h2>
      {wac.units.map((u) => (
        <div key={u.unit} className="admin__stack finance__wac">
          <span className="sg-t-label">{tDynamic(`admin.finance.wac.unit.${u.unit}`)}</span>
          <SummaryRow label={t('admin.finance.wac.position')} value={metalText(u.unit, u.quantity)} />
          <SummaryRow label={t('admin.finance.wac.basis')} value={tomanText(u.basisIrr)} divider />
          <SummaryRow
            label={tDynamic(`admin.finance.wac.average.${u.unit}`)}
            value={u.averageCostToman === null ? '—' : `${formatToman(BigInt(u.averageCostToman))} ${t('admin.finance.toman')}`}
            divider
          />
          <SummaryRow label={t('admin.finance.wac.realised')} value={tomanText(u.realisedIrr)} divider />
          <SummaryRow label={t('admin.finance.wac.unrealised')} value={u.unrealisedIrr === null ? '—' : tomanText(u.unrealisedIrr)} divider />
          {u.capitalWithoutMid > 0 ? (
            <span className="sg-t-caption admin__muted">
              {toPersianDigits(u.capitalWithoutMid)} {t('admin.finance.wac.unpriced')}
            </span>
          ) : null}
        </div>
      ))}
      <span className="sg-t-caption admin__muted">{t('admin.finance.wac.readOnly')}</span>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Latest journals
// ---------------------------------------------------------------------------

function Journals() {
  const [before, setBefore] = useState<string | null>(null);
  const path = `/v1/staff/ledger/journals?limit=10${before ? `&before=${before}` : ''}`;
  const q = useStaffQuery<{ journals: JournalView[] }>([...KEY, 'journals', before], path);
  return (
    <section className="admin__panel">
      <div className="reconcile__card-head">
        <h2 className="sg-t-body-strong">{t('admin.finance.journals')}</h2>
        <span className="sg-t-caption admin__muted">{t('admin.finance.ledger')}</span>
      </div>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError />
      ) : q.data.journals.length === 0 ? (
        <p className="sg-t-body admin__muted">{t('admin.finance.noJournals')}</p>
      ) : (
        <>
          <div className="admin__table-wrap">
            <table className="admin__table">
              <thead>
                <tr>
                  <th>{t('admin.finance.col.number')}</th>
                  <th>{t('admin.finance.col.time')}</th>
                  <th>{t('admin.finance.col.description')}</th>
                  <th>{t('admin.finance.col.amount')}</th>
                  <th>{t('admin.finance.col.actor')}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.journals.map((j) => (
                  <tr key={j.id}>
                    <td className="finance__num">{toPersianDigits(j.number)}</td>
                    <td className="finance__num">{formatTehranJalali(new Date(j.createdAt), 'MM/dd HH:mm')}</td>
                    <td>{journalLabel(j.type)}</td>
                    <td className="finance__num">{journalAmount(j)}</td>
                    <td>{actorText(j)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {q.data.journals.length === 10 ? (
            <Button size="sm" variant="secondary" onPress={() => setBefore(q.data.journals[9]!.number)}>
              {t('admin.finance.older')}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Profit-to-gold (disabled, P5-13) and treasury policies (P5-30)
// ---------------------------------------------------------------------------

function PolicyCards() {
  const q = useStaffQuery<{ policies: TreasuryPoliciesView }>([...KEY, 'policies'], '/v1/staff/treasury/policies');
  const me = useStaffQuery<{ staff: { permissions: string[] } }>(['staff-me'], '/v1/staff/auth/me');
  if (q.isPending) return <TableSkeleton />;
  if (q.isError) return <LoadError />;
  const p = q.data.policies;
  const canEdit = me.data?.staff.permissions.includes('settings_staff') ?? false;
  return (
    <>
      <section className="admin__panel">
        <h2 className="sg-t-body-strong">{t('admin.finance.profitToGold')}</h2>
        <SummaryRow label={t('admin.finance.profitToGold.rule')} value={`${formatPpmPercent(p.profitToGoldPpm)} ${t('admin.finance.profitToGold.ruleText')}`} />
        <SummaryRow label={t('admin.finance.profitToGold.period')} value={t('admin.finance.profitToGold.monthly')} divider />
        <SummaryRow label={t('admin.finance.profitToGold.amount')} value={t('admin.finance.profitToGold.amountAwaiting')} divider />
        <SummaryRow label={t('admin.finance.profitToGold.proposal')} value="—" divider />
        <span className="sg-t-caption admin__muted">{t('admin.finance.profitToGold.note')}</span>
        <Button size="sm" variant="secondary" isDisabled={p.taxRatePpm === null}>
          {t('admin.finance.profitToGold.create')}
        </Button>
        {p.taxRatePpm === null ? <span className="sg-t-caption admin__muted">{t('admin.finance.profitToGold.disabled')}</span> : null}
      </section>
      <section className="admin__panel">
        <div className="reconcile__card-head">
          <h2 className="sg-t-body-strong">{t('admin.finance.policies')}</h2>
          {p.pending.length > 0 ? <Badge tone="warning">{t('admin.finance.policies.pending')}</Badge> : canEdit ? <PolicyEditor policies={p} /> : null}
        </div>
        <SummaryRow label={t('admin.finance.policies.minGold')} value={gramsText(p.minCompanyGoldMg)} />
        <SummaryRow label={t('admin.finance.policies.target')} value={`${formatGramsFromMg(BigInt(p.targetMg))} ± ${gramsText(p.bandMg)}`} divider />
        <SummaryRow label={t('admin.finance.policies.freeLiquidity')} value={`${formatToman(BigInt(p.freeLiquidityToman))} ${t('admin.finance.toman')}`} divider />
        <SummaryRow label={t('admin.finance.policies.profitShare')} value={formatPpmPercent(p.profitToGoldPpm)} divider />
        <SummaryRow label={t('admin.finance.policies.surplus')} value={t('admin.finance.policies.surplusRule')} divider />
      </section>
    </>
  );
}

const POLICY_FIELDS = ['minCompanyGoldMg', 'freeLiquidityToman', 'profitToGoldPpm', 'targetMg', 'bandMg'] as const;
type PolicyField = (typeof POLICY_FIELDS)[number];

function PolicyEditor({ policies }: { policies: TreasuryPoliciesView }) {
  const action = useStaffAction(KEY);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const initial = Object.fromEntries(POLICY_FIELDS.map((k) => [k, policies[k]])) as Record<PolicyField, string>;
  const [values, setValues] = useState(initial);
  const valid = POLICY_FIELDS.every((k) => /^(0|[1-9][0-9]*)$/.test(values[k]));
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => { setValues(initial); setSent(false); action.clearError(); setOpen(true); }}>
        {t('admin.finance.policies.edit')}
      </Button>
      {sent ? <span className="sg-t-caption">{t('admin.finance.policies.sent')}</span> : null}
      <Dialog
        isOpen={open}
        onOpenChange={setOpen}
        title={t('admin.finance.policies')}
        description={t('admin.finance.policies.editHint')}
        footer={
          <>
            <Button variant="secondary" onPress={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button
              loading={action.busy}
              isDisabled={action.busy || !valid}
              onPress={() =>
                void action.run('/v1/staff/treasury/policies', values).then((res) => {
                  if (res !== null) {
                    setSent(true);
                    setOpen(false);
                  }
                })
              }
            >
              {t('admin.finance.policies.submit')}
            </Button>
          </>
        }
      >
        <div className="admin__stack">
          {POLICY_FIELDS.map((k) => (
            <TextField
              key={k}
              label={tDynamic(`admin.finance.policies.field.${k}`)}
              value={values[k]}
              inputMode="numeric"
              inputDir="ltr"
              onChange={(v: string) => setValues((s) => ({ ...s, [k]: normaliseDigits(v).replace(/[^0-9]/g, '') }))}
            />
          ))}
          {action.error ? <Alert tone="danger" title={action.error} /> : null}
        </div>
      </Dialog>
    </>
  );
}

function SegregationCard() {
  const q = useStaffQuery<{ segregation: SegregationView }>([...KEY, 'segregation'], '/v1/staff/treasury/segregation');
  if (q.isPending) return <TableSkeleton />;
  if (q.isError) return <LoadError />;
  const s = q.data.segregation;
  return (
    <section className="admin__panel">
      <h2 className="sg-t-body-strong">{t('admin.finance.segregation')}</h2>
      <SummaryRow label={t('admin.finance.segregation.customerFunds')} value={tomanText(s.customerFundsBankIrr)} />
      <SummaryRow label={t('admin.finance.segregation.liabilities')} value={tomanText(s.customerLiabilitiesIrr)} divider />
      <SummaryRow label={t('admin.finance.segregation.operating')} value={tomanText(s.operatingBankIrr)} divider />
      <Alert tone="info" title={t('admin.finance.segregation.blocked')} />
    </section>
  );
}
