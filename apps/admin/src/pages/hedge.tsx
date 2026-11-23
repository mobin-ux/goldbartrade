import {
  HEDGE_PURPOSE_CODES,
  type CounterpartyView,
  type HedgeProposal,
  type HedgePurposeCode,
  type HedgeTradeView,
  type HedgingOverview,
} from '@sharghi/contracts';
import { formatGramsFromMg, formatToman, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, TextField, type StatusTone } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton } from './common.js';
import { qtyLabel } from './counterparties.js';

const HEDGE_KEY = ['staff-hedging'] as const;
const digitsOnly = (v: string): string => normaliseDigits(v).replace(/[^0-9]/g, '');
const grams = (mg: string | bigint): string => `${formatGramsFromMg(BigInt(mg))} ${t('admin.counterparties.grams')}`;
const signedGrams = (mg: string): string => `${BigInt(mg) > 0n ? '+' : ''}${grams(mg)}`;
const unitOf = (instrument: 'GOLD_750' | 'EMAMI_COIN') => (instrument === 'GOLD_750' ? 'XAU750_MG' : 'EMAMI_PC') as CounterpartyView['unit'];

const STATE_TONE: Record<HedgeTradeView['state'], StatusTone> = { OPEN: 'warning', SETTLED: 'success', DISCREPANCY: 'danger', CANCELLED: 'neutral' };

function ExposurePanel({ v }: { v: HedgingOverview }) {
  const g = v.gold;
  const rows: [string, string][] = [
    [t('admin.hedge.vault'), grams(g.vault)],
    [t('admin.hedge.receivable'), grams(g.receivable)],
    [t('admin.hedge.payable'), grams(g.payable)],
    [t('admin.hedge.liabilities'), grams(g.customerLiabilities)],
    [t('admin.hedge.hardNet'), grams(g.hardNet)],
    [t('admin.hedge.economicNet'), grams(g.economicNet)],
    [t('admin.hedge.target'), g.target !== null && g.band !== null ? `${grams(g.target)} ± ${formatGramsFromMg(BigInt(g.band))}` : '—'],
  ];
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.hedge.goldVsTarget')}</h2>
      <dl className="admin__stack">
        {rows.map(([k, val]) => (
          <div key={k}>
            <dt className="sg-t-caption admin__muted">{k}</dt>
            <dd className="sg-t-body">{val}</dd>
          </div>
        ))}
      </dl>
      {g.open !== null ? (
        <span className="sg-t-body-strong">
          {t('admin.hedge.open')}: {signedGrams(g.open)} <Badge tone={g.inBand ? 'success' : 'danger'}>{g.inBand ? t('admin.hedge.inBand') : t('admin.hedge.outOfBand')}</Badge>
        </span>
      ) : null}
    </div>
  );
}

function LimitsPanel({ v }: { v: HedgingOverview }) {
  const p = v.policy;
  const c = v.coins;
  const owned = BigInt(c.vault) - BigInt(c.customerLiabilities);
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.hedge.limits')}</h2>
      <ul className="admin__stack">
        <li className="sg-t-body">
          {t('admin.hedge.maxLong')}: {grams(p.maxLongMg)}
        </li>
        <li className="sg-t-body">
          {t('admin.hedge.maxShort')}: {grams(p.maxShortMg)}
        </li>
        <li className="sg-t-body">
          {t('admin.hedge.maxValue')}: {formatToman(BigInt(p.maxExposureToman))}
        </li>
        <li className="sg-t-body">
          {t('admin.hedge.maxOpen')}: {toPersianDigits(p.maxOpenHours)} {t('admin.counterparties.hours')}
        </li>
      </ul>
      <p className="sg-t-caption admin__muted">{t('admin.hedge.limitsNote')}</p>
      <h3 className="sg-t-body-strong">{t('admin.hedge.coinsInVault')}</h3>
      <span className="sg-t-body">
        {qtyLabel('EMAMI_PC', c.vault)} · {t('admin.hedge.companyOwned')} {qtyLabel('EMAMI_PC', owned)}
        {c.target !== null && c.band !== null ? ` · ${t('admin.hedge.target')} ${toPersianDigits(c.target)} ± ${toPersianDigits(c.band)}` : ''}
      </span>
    </div>
  );
}

function PurposeSelect({ value, onChange }: { value: HedgePurposeCode; onChange: (v: HedgePurposeCode) => void }) {
  return (
    <select className="admin__select" aria-label={t('admin.hedge.purpose')} value={value} onChange={(e) => onChange(e.target.value as HedgePurposeCode)}>
      {HEDGE_PURPOSE_CODES.map((p) => (
        <option key={p} value={p}>
          {tDynamic(`admin.hedge.purpose.${p}`)}
        </option>
      ))}
    </select>
  );
}

function ProposalPanel({ counterparties }: { counterparties: CounterpartyView[] }) {
  const rank = useStaffAction(HEDGE_KEY);
  const accept = useStaffAction(HEDGE_KEY);
  const [instrument, setInstrument] = useState<'GOLD_750' | 'EMAMI_COIN'>('GOLD_750');
  const [side, setSide] = useState<'BUY' | 'SELL'>('SELL');
  const [quantity, setQuantity] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [proposal, setProposal] = useState<HedgeProposal | null>(null);
  const [policy, setPolicy] = useState<'BACK_TO_BACK' | 'NET'>('NET');
  const [reason, setReason] = useState('');
  const [purpose, setPurpose] = useState<HedgePurposeCode>('BAND_REBALANCE');
  const eligible = counterparties.filter((c) => c.status === 'ACTIVE' && c.unit === unitOf(instrument));
  const quotes = eligible.filter((c) => (prices[c.id] ?? '') !== '').map((c) => ({ counterpartyId: c.id, priceToman: prices[c.id]! }));
  const request = { instrument, side, quantity, quotes };
  const lines = proposal?.lines.filter((l) => l.suggestedQty !== '0').map((l) => ({ counterpartyId: l.counterpartyId, quantity: l.suggestedQty })) ?? [];
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.hedge.proposal')}</h2>
      <p className="sg-t-caption admin__muted">{t('admin.hedge.rankingNote')}</p>
      <div className="admin__actions">
        <select className="admin__select" aria-label={t('admin.hedge.col.side')} value={side} onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}>
          <option value="BUY">{t('admin.hedge.side.BUY')}</option>
          <option value="SELL">{t('admin.hedge.side.SELL')}</option>
        </select>
        <select className="admin__select" aria-label={t('admin.hedge.col.quantity')} value={instrument} onChange={(e) => setInstrument(e.target.value as 'GOLD_750' | 'EMAMI_COIN')}>
          <option value="GOLD_750">{t('admin.counterparties.grams')}</option>
          <option value="EMAMI_COIN">{t('admin.counterparties.coins')}</option>
        </select>
        <TextField label={t('admin.hedge.form.quantity')} value={quantity} onChange={(x) => setQuantity(digitsOnly(x))} inputDir="ltr" />
      </div>
      {eligible.map((c) => (
        <TextField key={c.id} label={`${c.name} · ${t('admin.hedge.form.price')}`} value={prices[c.id] ?? ''} onChange={(x) => setPrices({ ...prices, [c.id]: digitsOnly(x) })} inputDir="ltr" />
      ))}
      <Button
        size="sm"
        variant="secondary"
        isDisabled={quantity === '' || quotes.length === 0 || rank.busy}
        onPress={() =>
          void rank.run('/v1/staff/hedging/proposal', request).then((r) => {
            const p = (r?.['proposal'] as HedgeProposal | undefined) ?? null;
            setProposal(p);
            if (p) setPolicy(p.policy);
          })
        }
      >
        {t('admin.hedge.rank')}
      </Button>
      {rank.error ? <Alert tone="danger" title={rank.error} /> : null}
      {proposal ? (
        <>
          <Badge tone={proposal.policy === 'BACK_TO_BACK' ? 'warning' : 'neutral'}>{tDynamic(`admin.hedge.policy.${proposal.policy}`)}</Badge>
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.hedge.col.counterparty')}</th>
                <th>{t('admin.hedge.col.effectivePrice')}</th>
                <th>{t('admin.hedge.col.available')}</th>
                <th>{t('admin.hedge.col.settlement')}</th>
                <th>{t('admin.hedge.col.headroom')}</th>
                <th>{t('admin.hedge.col.share')}</th>
              </tr>
            </thead>
            <tbody>
              {proposal.lines.map((l) => (
                <tr key={l.counterpartyId}>
                  <td>
                    {l.name}
                    <span className="sg-t-caption admin__muted">
                      {' '}
                      {tDynamic(`admin.counterparties.type.${l.type}`)} · {t('admin.counterparties.col.score')} {toPersianDigits(l.score)}
                    </span>
                  </td>
                  <td>{formatToman(BigInt(l.effectivePriceToman))}</td>
                  <td>{qtyLabel(unitOf(proposal.instrument), l.availableQty)}</td>
                  <td>{l.settlementDays === 0 ? t('admin.counterparties.sameDay') : `${toPersianDigits(l.settlementDays)} ${t('admin.counterparties.days')}`}</td>
                  <td>{formatTomanFromRial(l.creditHeadroomIrr)}</td>
                  <td>{l.eligible ? qtyLabel(unitOf(proposal.instrument), l.suggestedQty) : <Badge tone="neutral">{t('admin.hedge.ineligible')}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {proposal.unfilledQty !== '0' ? <Alert tone="warning" title={`${t('admin.hedge.unfilled')}: ${qtyLabel(unitOf(proposal.instrument), proposal.unfilledQty)}`} /> : null}
          <div className="admin__actions">
            <select className="admin__select" aria-label={t('admin.hedge.policy.NET')} value={policy} onChange={(e) => setPolicy(e.target.value as 'BACK_TO_BACK' | 'NET')}>
              <option value="BACK_TO_BACK">{t('admin.hedge.policy.BACK_TO_BACK')}</option>
              <option value="NET">{t('admin.hedge.policy.NET')}</option>
            </select>
            <PurposeSelect value={purpose} onChange={setPurpose} />
          </div>
          {proposal.policy === 'BACK_TO_BACK' && policy === 'NET' ? <TextField label={t('admin.hedge.netReason')} value={reason} onChange={setReason} /> : null}
          <ConfirmAction
            label={t('admin.hedge.record')}
            title={t('admin.hedge.record')}
            description={`${tDynamic(`admin.hedge.side.${proposal.side}`)} · ${qtyLabel(unitOf(proposal.instrument), proposal.suggestedQty)} · ${formatTomanFromRial(proposal.suggestedTotalIrr)}`}
            isDisabled={lines.length === 0 || (proposal.policy === 'BACK_TO_BACK' && policy === 'NET' && reason.trim() === '')}
            busy={accept.busy}
            extra={accept.error ? <Alert tone="danger" title={accept.error} /> : undefined}
            onConfirm={async () => {
              const ok = (await accept.run('/v1/staff/hedging/proposal/accept', { ...request, chosenPolicy: policy, purposeCode: purpose, lines, ...(reason.trim() ? { reason: reason.trim() } : {}) })) !== null;
              if (ok) setProposal(null);
              return ok;
            }}
          />
        </>
      ) : null}
    </div>
  );
}

function CreateTrade({ counterparties }: { counterparties: CounterpartyView[] }) {
  const action = useStaffAction(HEDGE_KEY);
  const [cp, setCp] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [purpose, setPurpose] = useState<HedgePurposeCode>('BAND_REBALANCE');
  const chosen = counterparties.find((c) => c.id === cp);
  const instrument = chosen?.unit === 'EMAMI_PC' ? 'EMAMI_COIN' : 'GOLD_750';
  return (
    <details className="admin__panel">
      <summary className="sg-t-title">{t('admin.hedge.manual')}</summary>
      <div className="admin__stack">
        <select className="admin__select" aria-label={t('admin.hedge.col.counterparty')} value={cp} onChange={(e) => setCp(e.target.value)}>
          <option value="">{t('admin.hedge.col.counterparty')}</option>
          {counterparties
            .filter((c) => c.status !== 'SUSPENDED')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
        <select className="admin__select" aria-label={t('admin.hedge.col.side')} value={side} onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}>
          <option value="BUY">{t('admin.hedge.side.BUY')}</option>
          <option value="SELL">{t('admin.hedge.side.SELL')}</option>
        </select>
        <TextField label={t('admin.hedge.form.quantity')} value={quantity} onChange={(x) => setQuantity(digitsOnly(x))} inputDir="ltr" />
        <TextField label={t('admin.hedge.form.price')} value={price} onChange={(x) => setPrice(digitsOnly(x))} inputDir="ltr" />
        <PurposeSelect value={purpose} onChange={setPurpose} />
        <p className="sg-t-caption admin__muted">{t('admin.hedge.form.serverComputes')}</p>
        <ConfirmAction
          label={t('admin.hedge.record')}
          title={t('admin.hedge.record')}
          description={chosen ? `${tDynamic(`admin.hedge.side.${side}`)} · ${chosen.name} · ${qtyLabel(chosen.unit, quantity || '0')} · ${formatToman(BigInt(price || '0'))}` : ''}
          isDisabled={!chosen || quantity === '' || price === ''}
          busy={action.busy}
          extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
          onConfirm={async () => (await action.run('/v1/staff/hedging/trades', { counterpartyId: cp, side, instrument, quantity, priceToman: price, purposeCode: purpose })) !== null}
        />
      </div>
    </details>
  );
}

function TradeActions({ tr }: { tr: HedgeTradeView }) {
  const action = useStaffAction(HEDGE_KEY);
  const [reason, setReason] = useState('');
  if (tr.state !== 'OPEN') return null;
  const cashAction = tr.cashLeg.direction === 'PAY' ? 'pay' : 'receive';
  const describe = `${toPersianDigits(tr.humanCode)} · ${tr.counterpartyName} · ${formatTomanFromRial(tr.totalIrr)}`;
  return (
    <div className="admin__actions">
      {tr.cashLeg.state === 'PENDING' ? (
        <ConfirmAction
          label={t(cashAction === 'pay' ? 'admin.hedge.pay' : 'admin.hedge.receive')}
          title={t(cashAction === 'pay' ? 'admin.hedge.pay' : 'admin.hedge.receive')}
          description={describe}
          variant="secondary"
          busy={action.busy}
          extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
          onConfirm={async () => (await action.run(`/v1/staff/hedging/trades/${tr.id}/cash/${cashAction}`)) !== null}
        />
      ) : null}
      {tr.cashLeg.state === 'PENDING' && tr.goldLeg.state === 'PENDING_DELIVERY' ? (
        <ConfirmAction
          label={t('admin.hedge.cancel')}
          title={t('admin.hedge.cancel')}
          description={describe}
          variant="danger-soft"
          isDisabled={false}
          busy={action.busy}
          extra={
            <>
              <TextField label={t('admin.counterparties.reason')} value={reason} onChange={setReason} />
              {action.error ? <Alert tone="danger" title={action.error} /> : null}
            </>
          }
          onConfirm={async () => reason.trim() !== '' && (await action.run(`/v1/staff/hedging/trades/${tr.id}/cancel`, { reason: reason.trim() })) !== null}
        />
      ) : null}
    </div>
  );
}

function TradesPanel() {
  const q = useStaffQuery<{ trades: HedgeTradeView[]; total: number }>([...HEDGE_KEY, 'trades'], '/v1/staff/hedging/trades?limit=50');
  const list = q.data?.trades;
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.hedge.trades')}</h2>
      <p className="sg-t-caption admin__muted">{t('admin.hedge.tradesNote')}</p>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !list ? (
        <LoadError />
      ) : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.hedge.col.code')}</th>
                <th>{t('admin.hedge.col.counterparty')}</th>
                <th>{t('admin.hedge.col.side')}</th>
                <th>{t('admin.hedge.col.quantity')}</th>
                <th>{t('admin.hedge.col.price')}</th>
                <th>{t('admin.hedge.col.cash')}</th>
                <th>{t('admin.hedge.col.gold')}</th>
                <th>{t('admin.hedge.col.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((tr) => (
                <tr key={tr.id}>
                  <td className="sg-ltr">{toPersianDigits(tr.humanCode)}</td>
                  <td>{tr.counterpartyName}</td>
                  <td>{tDynamic(`admin.hedge.side.${tr.side}`)}</td>
                  <td>{qtyLabel(tr.unit, tr.quantity)}</td>
                  <td>{formatToman(BigInt(tr.priceToman))}</td>
                  <td>{tDynamic(`admin.hedge.cash.${tr.cashLeg.state}`)}</td>
                  <td>
                    {tDynamic(`admin.hedge.gold.${tr.goldLeg.state}`)}
                    {tr.goldLeg.discrepancyQty && tr.goldLeg.discrepancyQty !== '0' && tr.unit === 'XAU750_MG' ? ` · ${signedGrams(tr.goldLeg.discrepancyQty)}` : ''}
                  </td>
                  <td>
                    <Badge tone={STATE_TONE[tr.state]}>{tDynamic(`admin.hedge.state.${tr.state}`)}</Badge>
                  </td>
                  <td>
                    <TradeActions tr={tr} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
        </div>
      )}
    </div>
  );
}

/** AdminHedge (Phase 4 slices 3–4): exposure stub, limits, proposal, trade list + manual trade. */
export function HedgePage() {
  const q = useStaffQuery<{ hedging: HedgingOverview }>(HEDGE_KEY, '/v1/staff/hedging', { refetchIntervalMs: 15_000 });
  const cps = useStaffQuery<{ counterparties: CounterpartyView[] }>([...HEDGE_KEY, 'counterparties'], '/v1/staff/counterparties');
  const v = q.data?.hedging;
  const counterparties = cps.data?.counterparties ?? [];
  return (
    <AdminPage title={t('admin.hedge')}>
      <p className="sg-t-body admin__muted">{t('admin.hedge.subtitle')}</p>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !v ? (
        <LoadError />
      ) : (
        <>
          {v.breached ? (
            <Alert
              tone="danger"
              title={t('admin.hedge.breachedTitle')}
            >
              {v.breachReasons.map((r) => tDynamic(`admin.hedge.breach.${r}` as 'admin.hedge.breach.GOLD_BAND')).join(' · ')}
            </Alert>
          ) : null}
          <div className="admin__grid">
            <ExposurePanel v={v} />
            <LimitsPanel v={v} />
            <ProposalPanel counterparties={counterparties} />
          </div>
        </>
      )}
      <TradesPanel />
      <CreateTrade counterparties={counterparties} />
    </AdminPage>
  );
}
