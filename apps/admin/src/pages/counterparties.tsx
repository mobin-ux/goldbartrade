import { COUNTERPARTY_TYPES, type CounterpartyDetail, type CounterpartyType, type CounterpartyView, type HedgeTradeView, type SettlementTerms } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, SegmentedControl, TextField, type StatusTone } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton } from './common.js';

const CP_KEY = ['staff-counterparties'] as const;
const digitsOnly = (v: string): string => normaliseDigits(v).replace(/[^0-9]/g, '');
const tomanToRialString = (toman: string): string => (toman === '' || /^0+$/.test(toman) ? '0' : `${toman.replace(/^0+/, '')}0`);

const STATUS_TONE: Record<CounterpartyView['status'], StatusTone> = { ACTIVE: 'success', LIMITED: 'warning', SUSPENDED: 'danger' };

export function qtyLabel(unit: CounterpartyView['unit'], qty: string | bigint): string {
  return unit === 'XAU750_MG' ? `${formatGramsFromMg(BigInt(qty))} ${t('admin.counterparties.grams')}` : `${toPersianDigits(qty.toString())} ${t('admin.counterparties.coins')}`;
}

function termsLabel(s: SettlementTerms): string {
  const days = s.settlementDays === 0 ? t('admin.counterparties.sameDay') : s.settlementDays === 1 ? t('admin.counterparties.nextDay') : `${toPersianDigits(s.settlementDays)} ${t('admin.counterparties.days')}`;
  return `${tDynamic(`admin.counterparties.mode.${s.mode}`)} · ${days}`;
}

function lotsLabel(c: CounterpartyView): string {
  return `${qtyLabel(c.unit, c.minLot)} ${t('admin.counterparties.to')} ${qtyLabel(c.unit, c.maxLot)}`;
}

/** «۱٬۵۰۰ م»-style is design shorthand; we show full Toman to avoid rounding money on screen. */
const toman = (irr: string): string => formatTomanFromRial(irr);

function CreateForm() {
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
    <details className="admin__panel">
      <summary className="sg-t-title">{t('admin.counterparties.add')}</summary>
      <div className="admin__stack">
        <TextField label={t('admin.counterparties.form.name')} value={name} onChange={setName} />
        <select className="admin__select" aria-label={t('admin.counterparties.col.name')} value={type} onChange={(e) => setType(e.target.value as CounterpartyType)}>
          {COUNTERPARTY_TYPES.map((k) => (
            <option key={k} value={k}>
              {tDynamic(`admin.counterparties.type.${k}`)}
            </option>
          ))}
        </select>
        <select className="admin__select" aria-label={t('admin.counterparties.col.terms')} value={mode} onChange={(e) => setMode(e.target.value as SettlementTerms['mode'])}>
          {(['PREPAY', 'DVP', 'PAY_AFTER_DELIVERY'] as const).map((m) => (
            <option key={m} value={m}>
              {tDynamic(`admin.counterparties.mode.${m}`)}
            </option>
          ))}
        </select>
        <TextField label={t('admin.counterparties.form.days')} value={days} onChange={(x) => setDays(digitsOnly(x))} inputDir="ltr" />
        <TextField label={t('admin.counterparties.form.feePpm')} value={fee} onChange={(x) => setFee(digitsOnly(x))} inputDir="ltr" />
        <TextField label={t('admin.counterparties.form.minLot')} value={minLot} onChange={(x) => setMinLot(digitsOnly(x))} inputDir="ltr" />
        <TextField label={t('admin.counterparties.form.maxLot')} value={maxLot} onChange={(x) => setMaxLot(digitsOnly(x))} inputDir="ltr" />
        {type === 'COIN' ? null : <TextField label={t('admin.counterparties.form.toleranceMg')} value={tolerance} onChange={(x) => setTolerance(digitsOnly(x))} inputDir="ltr" />}
        <TextField label={t('admin.counterparties.form.creditToman')} value={credit} onChange={(x) => setCredit(digitsOnly(x))} inputDir="ltr" />
        <ConfirmAction
          label={t('admin.counterparties.add')}
          title={t('admin.counterparties.add')}
          description={`${name} · ${tDynamic(`admin.counterparties.type.${type}`)}${credit ? ` · ${t('admin.counterparties.col.credit')} ${toman(tomanToRialString(credit))} (${t('admin.counterparties.saveForSecond')})` : ''}`}
          isDisabled={!valid}
          busy={action.busy}
          extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
          onConfirm={async () => (await action.run('/v1/staff/counterparties', body)) !== null}
        />
      </div>
    </details>
  );
}

function TradesTable({ trades, unit }: { trades: HedgeTradeView[]; unit: CounterpartyView['unit'] }) {
  if (trades.length === 0) return <p className="sg-t-body admin__muted">{t('common.empty')}</p>;
  return (
    <table className="admin__table">
      <thead>
        <tr>
          <th>{t('admin.hedge.col.code')}</th>
          <th>{t('admin.hedge.col.side')}</th>
          <th>{t('admin.hedge.col.quantity')}</th>
          <th>{t('admin.hedge.col.status')}</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((tr) => (
          <tr key={tr.id}>
            <td className="sg-ltr">{toPersianDigits(tr.humanCode)}</td>
            <td>{tDynamic(`admin.hedge.side.${tr.side}`)}</td>
            <td>{qtyLabel(unit, tr.quantity)}</td>
            <td>{tr.state === 'OPEN' ? tDynamic(`admin.hedge.gold.${tr.goldLeg.state}`) : tDynamic(`admin.hedge.state.${tr.state}`)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Detail({ id }: { id: string }) {
  const q = useStaffQuery<{ counterparty: CounterpartyDetail }>([...CP_KEY, id], `/v1/staff/counterparties/${id}`);
  const action = useStaffAction(CP_KEY);
  const [reason, setReason] = useState('');
  const [credit, setCredit] = useState('');
  const [minLot, setMinLot] = useState('');
  const [maxLot, setMaxLot] = useState('');
  const c = q.data?.counterparty;
  if (q.isPending) return <TableSkeleton />;
  if (q.isError || !c) return <LoadError />;
  const suspended = c.status === 'SUSPENDED';
  const pending = c.pendingApprovals.length > 0;
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{c.name}</h2>
      <span className="sg-t-caption admin__muted">{tDynamic(`admin.counterparties.type.${c.type}`)}</span>
      {pending ? <Badge tone="warning">{t('admin.counterparties.pendingApproval')}</Badge> : null}
      <dl className="admin__stack">
        <dt className="sg-t-caption admin__muted">{t('admin.counterparties.fillRate')}</dt>
        <dd className="sg-t-body">{formatPpmPercent(BigInt(c.metrics.fillRatePpm))}</dd>
        <dt className="sg-t-caption admin__muted">{t('admin.counterparties.avgDelay')}</dt>
        <dd className="sg-t-body">
          {toPersianDigits(c.metrics.avgDelayHours)} {t('admin.counterparties.hours')}
        </dd>
        <dt className="sg-t-caption admin__muted">{t('admin.counterparties.assayDiffRate')}</dt>
        <dd className="sg-t-body">{formatPpmPercent(BigInt(c.metrics.assayDiffRatePpm))}</dd>
        {c.unit === 'XAU750_MG' ? (
          <>
            <dt className="sg-t-caption admin__muted">{t('admin.counterparties.tolerance')}</dt>
            <dd className="sg-t-body">
              {toPersianDigits(c.weightToleranceMgPer100g)} {t('admin.counterparties.perHundredGrams')}
            </dd>
          </>
        ) : null}
        <dt className="sg-t-caption admin__muted">{t('admin.counterparties.openReceivable')}</dt>
        <dd className="sg-t-body">{qtyLabel(c.unit, c.openReceivableQty)}</dd>
        <dt className="sg-t-caption admin__muted">{t('admin.counterparties.openCashPayable')}</dt>
        <dd className="sg-t-body">{toman(c.openCashPayableIrr)}</dd>
      </dl>
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
      <details>
        <summary className="sg-t-body-strong">{t('admin.counterparties.editTerms')}</summary>
        <div className="admin__stack">
          <TextField label={t('admin.counterparties.form.minLot')} value={minLot} onChange={(x) => setMinLot(digitsOnly(x))} inputDir="ltr" />
          <TextField label={t('admin.counterparties.form.maxLot')} value={maxLot} onChange={(x) => setMaxLot(digitsOnly(x))} inputDir="ltr" />
          <ConfirmAction
            label={t('admin.counterparties.editTerms')}
            title={t('admin.counterparties.editTerms')}
            description={`${c.name} · ${lotsLabel(c)}`}
            variant="secondary"
            isDisabled={minLot === '' && maxLot === ''}
            busy={action.busy}
            onConfirm={async () =>
              (await action.run(`/v1/staff/counterparties/${c.id}`, { expectedVersion: c.version, ...(minLot ? { minLot } : {}), ...(maxLot ? { maxLot } : {}) }, 'PATCH')) !== null
            }
          />
        </div>
      </details>
      <TextField label={t('admin.counterparties.reason')} value={reason} onChange={setReason} />
      <TextField label={t('admin.counterparties.form.creditToman')} value={credit} onChange={(x) => setCredit(digitsOnly(x))} inputDir="ltr" />
      <div className="admin__actions">
        <ConfirmAction
          label={t('admin.counterparties.changeCredit')}
          title={t('admin.counterparties.saveForSecond')}
          description={`${c.name} · ${t('admin.counterparties.col.credit')}: ${toman(c.creditLimitIrr)} → ${toman(tomanToRialString(credit))}`}
          variant="secondary"
          isDisabled={credit === '' || reason.trim() === ''}
          busy={action.busy}
          onConfirm={async () => (await action.run(`/v1/staff/counterparties/${c.id}/credit`, { creditLimitIrr: tomanToRialString(credit), reason: reason.trim() })) !== null}
        />
        <ConfirmAction
          label={suspended ? t('admin.counterparties.reactivate') : t('admin.counterparties.suspend')}
          title={t('admin.counterparties.saveForSecond')}
          description={`${c.name} · ${suspended ? t('admin.counterparties.reactivate') : t('admin.counterparties.suspend')}`}
          variant={suspended ? 'secondary' : 'danger-soft'}
          isDisabled={reason.trim() === ''}
          busy={action.busy}
          onConfirm={async () => (await action.run(`/v1/staff/counterparties/${c.id}/${suspended ? 'reactivate' : 'suspend'}`, { reason: reason.trim() })) !== null}
        />
      </div>
      <h3 className="sg-t-body-strong">{t('admin.counterparties.recentTrades')}</h3>
      <TradesTable trades={c.recentTrades} unit={c.unit} />
    </div>
  );
}

/** AdminCounterparties (Phase 4 slice 2). Credit and suspension go to second approval (P4-8). */
export function CounterpartiesPage() {
  const [filter, setFilter] = useState<'ALL' | CounterpartyType>('ALL');
  const [selected, setSelected] = useState<string | null>(null);
  const q = useStaffQuery<{ counterparties: CounterpartyView[] }>([...CP_KEY, filter], `/v1/staff/counterparties${filter === 'ALL' ? '' : `?type=${filter}`}`);
  const list = q.data?.counterparties;
  return (
    <AdminPage title={t('admin.counterparties')}>
      <p className="sg-t-body admin__muted">{t('admin.counterparties.subtitle')}</p>
      <SegmentedControl
        aria-label={t('admin.counterparties')}
        options={(['ALL', ...COUNTERPARTY_TYPES] as const).map((k) => ({ id: k, label: k === 'ALL' ? t('admin.counterparties.filter.ALL') : tDynamic(`admin.counterparties.type.${k}`) }))}
        value={filter}
        onChange={(id) => setFilter(id as typeof filter)}
      />
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !list ? (
        <LoadError />
      ) : (
        <div className="admin__grid">
          <div className="admin__panel admin__table-wrap">
            <table className="admin__table">
              <thead>
                <tr>
                  <th>{t('admin.counterparties.col.name')}</th>
                  <th>{t('admin.counterparties.col.terms')}</th>
                  <th>{t('admin.counterparties.col.lots')}</th>
                  <th>{t('admin.counterparties.col.credit')}</th>
                  <th>{t('admin.counterparties.col.used')}</th>
                  <th>{t('admin.counterparties.col.score')}</th>
                  <th>{t('admin.counterparties.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Button size="sm" variant="tonal" onPress={() => setSelected(c.id)}>
                        {c.name}
                      </Button>
                      <span className="sg-t-caption admin__muted"> {tDynamic(`admin.counterparties.type.${c.type}`)}</span>
                    </td>
                    <td>{termsLabel(c.settlementTerms)}</td>
                    <td>{lotsLabel(c)}</td>
                    <td>{toman(c.creditLimitIrr)}</td>
                    <td>{c.creditUsedPpm === null ? '—' : `${formatPpmPercent(BigInt(c.creditUsedPpm))} ${t('admin.counterparties.usedSuffix')}`}</td>
                    <td>{toPersianDigits(c.score)}</td>
                    <td>
                      <Badge tone={STATUS_TONE[c.status]}>{tDynamic(`admin.counterparties.status.${c.status}`)}</Badge>
                      {c.pendingApprovals.length > 0 ? <Badge tone="warning">{t('admin.counterparties.pendingApproval')}</Badge> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
          </div>
          {selected ? <Detail id={selected} /> : <p className="sg-t-body admin__muted">{t('admin.counterparties.select')}</p>}
          <CreateForm />
        </div>
      )}
    </AdminPage>
  );
}
