import {
  HEDGE_PURPOSE_CODES,
  type CounterpartyView,
  type HedgeProposal,
  type HedgePurposeCode,
  type HedgeTradeView,
  type HedgingOverview,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatGramsFromMg,
  formatGramsGrouped,
  formatToman,
  formatTomanFromRial,
  normaliseDigits,
  t,
  toPersianDigits,
} from '@sharghi/i18n';
import { asRial, rialToTomanFloor } from '@sharghi/money';
import { Alert, Dialog } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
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
import { capText } from './deposits.js';
import { Glance } from './orders.js';
import { gramsShort } from './treasury.js';

const HEDGE_KEY = ['staff-hedging'] as const;
const MILLION = 1_000_000n;
const digitsOnly = (v: string): string => normaliseDigits(v).replace(/[^0-9]/g, '');
const count = (n: number | string | bigint): string => toPersianDigits(n.toString());
const unitOf = (instrument: 'GOLD_750' | 'EMAMI_COIN'): CounterpartyView['unit'] =>
  instrument === 'GOLD_750' ? 'XAU750_MG' : 'EMAMI_PC';
const sign = (n: bigint): string => (n > 0n ? '+' : n < 0n ? '−' : '');
const abs = (n: bigint): bigint => (n < 0n ? -n : n);

/** "۲۵٫۰۰۰ گرم" / "۳ عدد سکه", as the trade table writes quantities. */
export function qtyText(unit: CounterpartyView['unit'], qty: string | bigint): string {
  return unit === 'XAU750_MG'
    ? `${formatGramsFromMg(BigInt(qty))} ${t('admin.treasury.grams')}`
    : fillMessage(t('admin.hedge.coinQty'), { n: count(qty) });
}

/** "۲۵ گرم" / "۳ سکه": short form (proposal shares, receivables). */
export function qtyShort(unit: CounterpartyView['unit'], qty: string | bigint): string {
  return unit === 'XAU750_MG'
    ? `${gramsShort(qty)} ${t('admin.treasury.grams')}`
    : `${count(qty)} ${t('admin.counterparties.coins')}`;
}

/** همان روز / فردا / ۳ روز. */
export function settleDays(days: number): string {
  if (days === 0) return t('admin.counterparties.sameDay');
  if (days === 1) return t('admin.counterparties.nextDay');
  return `${count(days)} ${t('admin.counterparties.days')}`;
}

/** "۹۲۰ از ۱٬۵۰۰ میلیون تومان" when both are whole millions, else whole Toman. */
function tomanOf(value: bigint, max: bigint): string {
  if (value % MILLION === 0n && max % MILLION === 0n && max > 0n) {
    return fillMessage(t('admin.hedge.ofMillions'), {
      value: formatToman(value / MILLION),
      max: formatToman(max / MILLION),
    });
  }
  return fillMessage(t('admin.hedge.ofToman'), {
    value: formatToman(value),
    max: formatToman(max),
  });
}

/** Credit headroom as the boards write it ("۸۴۰ میلیون"), whole Toman when not whole millions. */
const headroom = (irr: string): string => capText(rialToTomanFloor(asRial(BigInt(irr))).toString());

function openFor(fromIso: string | null, nowIso: string): string {
  if (!fromIso) return count(0);
  const minutes = Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(fromIso)) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0
    ? fillMessage(t('admin.hedge.durHM'), { h: count(h), m: count(m) })
    : fillMessage(t('admin.hedge.durM'), { m: count(m) });
}

export function HedgePage() {
  const q = useStaffQuery<{ hedging: HedgingOverview }>(HEDGE_KEY, '/v1/staff/hedging', {
    refetchIntervalMs: 15_000,
  });
  const cps = useStaffQuery<{ counterparties: CounterpartyView[] }>(
    [...HEDGE_KEY, 'counterparties'],
    '/v1/staff/counterparties',
  );
  const flash = useFlash();
  const v = q.data?.hedging;
  const counterparties = cps.data?.counterparties ?? [];
  return (
    <>
      <AdmPageHead title={t('admin.hedge')} subtitle={t('admin.hedge.subtitle')}>
        <Link to="/counterparties" className="adm-btn adm-btn--secondary">
          <I.CounterpartiesIcon size={18} />
          {t('admin.counterparties')}
        </Link>
      </AdmPageHead>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !v ? (
        <LoadError error={q.error} />
      ) : (
        <>
          {v.breached ? (
            <div className="adm-trs__alert">
              <Alert tone="danger" title={t('admin.hedge.breachedTitle')}>
                {v.breachReasons.map((r) => t(`admin.hedge.breach.${r}`)).join(' · ')}
              </Alert>
            </div>
          ) : null}
          <div className="adm-trs">
            <div className="adm-stack">
              <ExposureCard v={v} />
              <ProposalCard v={v} counterparties={counterparties} onFlash={flash.show} />
            </div>
            <div className="adm-stack">
              <LimitsCard v={v} />
              <CoinsCard v={v} />
            </div>
          </div>
        </>
      )}
      <TradesCard counterparties={counterparties} onFlash={flash.show} />
      <Flash message={flash.message} />
    </>
  );
}

/** −max short … target … +max long; the green band is target ± band; the dot is the open position. */
function Gauge({ v }: { v: HedgingOverview }) {
  const g = v.gold;
  const band = BigInt(g.band ?? v.policy.bandMg);
  const low = BigInt(v.policy.maxShortMg) > 0n ? BigInt(v.policy.maxShortMg) : band * 3n;
  const high = BigInt(v.policy.maxLongMg) > 0n ? BigInt(v.policy.maxLongMg) : band * 3n;
  const span = low + high;
  if (span === 0n || g.open === null) return null;
  const open = BigInt(g.open);
  const clamped = open < -low ? -low : open > high ? high : open;
  // geometry only (percent of the bar), not money
  const pct = (x: bigint): string => `${(Number(((x + low) * 10_000n) / span) / 100).toFixed(2)}%`;
  const ticks: Array<[bigint, string]> = [
    [-low, `−${gramsShort(low)}`],
    [-band, `−${gramsShort(band)}`],
    [0n, t('admin.hedge.targetShort')],
    [band, `+${gramsShort(band)}`],
    [high, `+${gramsShort(high)}`],
  ];
  return (
    <div className="adm-hdg__gauge">
      <div
        className="adm-hdg__bar"
        dir="ltr"
        role="img"
        aria-label={`${t('admin.hedge.open')}: ${sign(open)}${gramsShort(abs(open))} ${t('admin.treasury.grams')}`}
      >
        <span className="adm-hdg__track" />
        <span
          className="adm-hdg__band"
          style={{ left: pct(-band), width: `calc(${pct(band)} - ${pct(-band)})` }}
        />
        <span className="adm-hdg__target" style={{ left: pct(0n) }} />
        <span
          className={`adm-hdg__dot${g.inBand ? ' adm-hdg__dot--ok' : ''}`}
          style={{ left: `calc(${pct(clamped)} - 9px)` }}
        />
        <span
          dir="rtl"
          className={`adm-hdg__val${g.inBand ? ' adm-hdg__val--ok' : ''}`}
          style={{ left: `calc(${pct(clamped)} - 40px)` }}
        >
          {`${sign(open)}${gramsShort(abs(open))} ${t('admin.treasury.grams')}`}
        </span>
        {ticks.map(([x, label]) => (
          <span key={label} className="adm-hdg__tick" style={{ left: `calc(${pct(x)} - 20px)` }}>
            {label}
          </span>
        ))}
      </div>
      <p className="adm-caption">{t('admin.hedge.gaugeNote')}</p>
    </div>
  );
}

function ExposureCard({ v }: { v: HedgingOverview }) {
  const g = v.gold;
  const grams = (mg: string): string =>
    `${formatGramsGrouped(BigInt(mg))} ${t('admin.treasury.grams')}`;
  const open = g.open === null ? null : BigInt(g.open);
  return (
    <AdmCard
      titleId="hdg-x"
      title={t('admin.hedge.goldVsTarget')}
      caption={fillMessage(t('admin.hedge.policyNote'), {
        n: gramsShort(v.policy.backToBackAboveMg),
      })}
    >
      <div className="adm-card__body">
        <Gauge v={v} />
        <dl className="adm-glance">
          <Glance label={t('admin.hedge.vault')}>{grams(g.vault)}</Glance>
          <Glance label={t('admin.hedge.receivable')}>{grams(g.receivable)}</Glance>
          <Glance label={t('admin.hedge.payable')}>{grams(g.payable)}</Glance>
          <Glance label={t('admin.hedge.liabilities')}>{grams(g.customerLiabilities)}</Glance>
          <Glance label={t('admin.hedge.hardNet')}>{grams(g.hardNet)}</Glance>
          <Glance label={t('admin.hedge.economicNet')}>{grams(g.economicNet)}</Glance>
          <Glance label={t('admin.hedge.target')}>
            {g.target !== null && g.band !== null
              ? `${formatGramsGrouped(BigInt(g.target))} ± ${gramsShort(g.band)} ${t('admin.treasury.grams')}`
              : '—'}
          </Glance>
          <Glance label={t('admin.hedge.open')}>
            {open === null ? (
              '—'
            ) : (
              <span
                className={g.inBand ? undefined : 'adm-hdg__warn'}
              >{`${sign(open)}${formatGramsFromMg(abs(open))} ${t('admin.treasury.grams')}`}</span>
            )}
          </Glance>
        </dl>
      </div>
    </AdmCard>
  );
}

/** Share of a limit used, in whole percent (bar geometry only). */
function usedPct(value: bigint, max: bigint): number {
  if (max <= 0n) return value > 0n ? 100 : 0;
  const pct = (value * 100n) / max;
  return Number(pct > 100n ? 100n : pct);
}

function LimitRow({ label, value, pct }: { label: string; value: string; pct: number }) {
  const tone = pct >= 100 ? 'danger' : pct >= 50 ? 'warning' : 'ok';
  return (
    <div className="adm-hdg__limit">
      <div className="adm-hdg__limit-row">
        <span className="adm-hdg__limit-label">{label}</span>
        <span className="adm-hdg__limit-value">{value}</span>
      </div>
      <span
        role="meter"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
        className="adm-hdg__meter"
      >
        <span
          className={`adm-hdg__meter-fill adm-hdg__meter-fill--${tone}`}
          style={{ width: `${pct}%` }}
        />
      </span>
    </div>
  );
}

function LimitsCard({ v }: { v: HedgingOverview }) {
  const p = v.policy;
  const b = v.book;
  const of = (value: string, max: string): string =>
    fillMessage(t('admin.hedge.ofGrams'), { value: gramsShort(value), max: gramsShort(max) });
  const ageMin = b.oldestOpenAt
    ? BigInt(Math.max(0, Math.floor((Date.parse(v.now) - Date.parse(b.oldestOpenAt)) / 60_000)))
    : 0n;
  return (
    <AdmCard titleId="hdg-l" title={t('admin.hedge.limits')}>
      <div className="adm-card__body adm-hdg__side">
        <LimitRow
          label={t('admin.hedge.maxLong')}
          value={of(b.openLongMg, p.maxLongMg)}
          pct={usedPct(BigInt(b.openLongMg), BigInt(p.maxLongMg))}
        />
        <LimitRow
          label={t('admin.hedge.maxShort')}
          value={of(b.openShortMg, p.maxShortMg)}
          pct={usedPct(BigInt(b.openShortMg), BigInt(p.maxShortMg))}
        />
        <LimitRow
          label={t('admin.hedge.maxValue')}
          value={tomanOf(BigInt(b.openExposureToman), BigInt(p.maxExposureToman))}
          pct={usedPct(BigInt(b.openExposureToman), BigInt(p.maxExposureToman))}
        />
        <LimitRow
          label={t('admin.hedge.maxOpen')}
          value={fillMessage(t('admin.hedge.ofHours'), {
            value: openFor(b.oldestOpenAt, v.now),
            max: count(p.maxOpenHours),
          })}
          pct={usedPct(ageMin, BigInt(p.maxOpenHours) * 60n)}
        />
        <p className="adm-caption">{t('admin.hedge.limitsNote')}</p>
      </div>
    </AdmCard>
  );
}

function CoinsCard({ v }: { v: HedgingOverview }) {
  const c = v.coins;
  const coins = (n: string | bigint): string => `${count(n)} ${t('admin.treasury.coinsUnit')}`;
  const open = c.open === null ? null : BigInt(c.open);
  return (
    <AdmCard titleId="hdg-c" title={t('admin.treasury.kind.COIN_BATCH')}>
      <div className="adm-card__body adm-hdg__side">
        <dl className="adm-glance">
          <Glance label={t('admin.hedge.coinsInVault')}>{coins(c.vault)}</Glance>
          <Glance label={t('admin.hedge.liabilities')}>{coins(c.customerLiabilities)}</Glance>
          <Glance label={t('admin.hedge.companyOwned')}>
            {coins(BigInt(c.vault) - BigInt(c.customerLiabilities))}
          </Glance>
          <Glance label={t('admin.hedge.targetShort')}>
            {c.target !== null && c.band !== null ? `${count(c.target)} ± ${coins(c.band)}` : '—'}
          </Glance>
          <Glance label={t('admin.hedge.open')}>
            {open === null ? (
              '—'
            ) : (
              <span
                className={c.inBand ? undefined : 'adm-hdg__warn'}
              >{`${sign(open)}${coins(abs(open))} · ${t(c.inBand ? 'admin.hedge.inBand' : 'admin.hedge.outOfBand')}`}</span>
            )}
          </Glance>
        </dl>
      </div>
    </AdmCard>
  );
}

function PurposeField({
  value,
  onChange,
}: {
  value: HedgePurposeCode;
  onChange: (v: HedgePurposeCode) => void;
}) {
  return (
    <Field id="hdg-purpose" label={t('admin.hedge.purpose')}>
      <select
        id="hdg-purpose"
        value={value}
        onChange={(e) => onChange(e.target.value as HedgePurposeCode)}
      >
        {HEDGE_PURPOSE_CODES.map((p) => (
          <option key={p} value={p}>
            {t(`admin.hedge.purpose.${p}`)}
          </option>
        ))}
      </select>
    </Field>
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

function ProposalCard({
  v,
  counterparties,
  onFlash,
}: {
  v: HedgingOverview;
  counterparties: CounterpartyView[];
  onFlash: (m: string) => void;
}) {
  const rank = useStaffAction(HEDGE_KEY);
  const accept = useStaffAction(HEDGE_KEY);
  const open = v.gold.open === null ? 0n : BigInt(v.gold.open);
  const [instrument, setInstrument] = useState<'GOLD_750' | 'EMAMI_COIN'>('GOLD_750');
  const [side, setSide] = useState<'BUY' | 'SELL'>(open < 0n ? 'BUY' : 'SELL');
  const [quantity, setQuantity] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [proposal, setProposal] = useState<HedgeProposal | null>(null);
  const [split, setSplit] = useState<Record<string, string> | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [policy, setPolicy] = useState<'BACK_TO_BACK' | 'NET'>('NET');
  const [reason, setReason] = useState('');
  const [purpose, setPurpose] = useState<HedgePurposeCode>('BAND_REBALANCE');
  const unit = unitOf(instrument);
  const candidates = counterparties.filter((c) => c.status !== 'SUSPENDED' && c.unit === unit);
  const quotes = candidates
    .filter((c) => (prices[c.id] ?? '') !== '')
    .map((c) => ({ counterpartyId: c.id, priceToman: prices[c.id]! }));
  const request = { instrument, side, quantity, quotes };
  const shares = proposal
    ? proposal.lines
        .map((l) => ({
          counterpartyId: l.counterpartyId,
          quantity: split ? (split[l.counterpartyId] ?? '0') : l.suggestedQty,
        }))
        .filter((l) => l.quantity !== '' && !/^0+$/.test(l.quantity))
    : [];
  const shareTotal = shares.reduce((a, l) => a + BigInt(l.quantity), 0n);
  const reset = () => {
    setProposal(null);
    setSplit(null);
  };
  const title = proposal
    ? fillMessage(
        t(proposal.side === 'SELL' ? 'admin.hedge.proposalSell' : 'admin.hedge.proposalBuy'),
        { qty: qtyShort(unitOf(proposal.instrument), proposal.quantity) },
      )
    : t('admin.hedge.proposal');
  const overriding = proposal?.policy === 'BACK_TO_BACK' && policy === 'NET';
  return (
    <section className="adm-card" aria-labelledby="hdg-p">
      <div className="adm-card__head">
        <div className="adm-card__titles">
          <h2 id="hdg-p" className="adm-card__title">
            {title}
          </h2>
        </div>
        {proposal ? (
          <button
            type="button"
            className="adm-btn adm-btn--ghost adm-btn--sm adm-hdg__requote"
            onClick={reset}
          >
            {t('admin.hedge.newQuotes')}
          </button>
        ) : null}
      </div>
      <p className="adm-caption adm-hdg__note">{t('admin.hedge.rankingNote')}</p>
      {proposal ? null : (
        <div className="adm-hdg__ask">
          <div className="adm-inp">
            <select
              aria-label={t('admin.hedge.col.side')}
              value={side}
              onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}
            >
              <option value="SELL">{t('admin.hedge.side.SELL')}</option>
              <option value="BUY">{t('admin.hedge.side.BUY')}</option>
            </select>
          </div>
          <div className="adm-inp">
            <select
              aria-label={t('admin.hedge.instrument')}
              value={instrument}
              onChange={(e) => setInstrument(e.target.value as 'GOLD_750' | 'EMAMI_COIN')}
            >
              <option value="GOLD_750">{t('admin.hedge.instrument.GOLD_750')}</option>
              <option value="EMAMI_COIN">{t('admin.treasury.kind.COIN_BATCH')}</option>
            </select>
          </div>
          <div className="adm-inp adm-hdg__qty">
            <input
              dir="ltr"
              inputMode="numeric"
              aria-label={t('admin.hedge.form.quantity')}
              placeholder={t('admin.hedge.form.quantity')}
              value={quantity}
              onChange={(e) => setQuantity(digitsOnly(e.target.value))}
            />
          </div>
          <button
            type="button"
            className="adm-btn adm-btn--secondary"
            disabled={quantity === '' || quotes.length === 0 || rank.busy}
            onClick={async () => {
              const r = await rank.run('/v1/staff/hedging/proposal', request);
              const p = (r?.['proposal'] as HedgeProposal | undefined) ?? null;
              setProposal(p);
              setSplit(null);
              if (p) setPolicy(p.policy);
            }}
          >
            {t('admin.hedge.rank')}
          </button>
        </div>
      )}
      {rank.error ? <Alert tone="danger" title={rank.error} /> : null}
      <div className="adm-hscroll">
        <table className="adm-tbl adm-hdg__ptbl" aria-label={t('admin.hedge.proposal')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.hedge.col.counterparty')}</th>
              <th scope="col" className="adm-tbl__end">
                {proposal ? t('admin.hedge.col.effectivePrice') : t('admin.hedge.col.quote')}
              </th>
              <th scope="col" className="adm-tbl__end">
                {t('admin.hedge.col.available')}
              </th>
              <th scope="col">{t('admin.hedge.col.settlement')}</th>
              <th scope="col" className="adm-tbl__end">
                {t('admin.hedge.col.headroom')}
              </th>
              <th scope="col" className="adm-tbl__end">
                {t('admin.hedge.col.share')}
              </th>
            </tr>
          </thead>
          <tbody>
            {proposal
              ? proposal.lines.map((l) => {
                  const u = unitOf(proposal.instrument);
                  return (
                    <tr key={l.counterpartyId}>
                      <td>
                        <span className="adm-who">
                          <span className="adm-who__name">{l.name}</span>
                          <span className="adm-who__sub">{`${t(`admin.counterparties.type.${l.type}`)} · ${fillMessage(t('admin.hedge.score'), { n: count(l.score) })}`}</span>
                        </span>
                      </td>
                      <td className="adm-tbl__end">
                        <span className={l.rank === 1 ? 'adm-hdg__best' : 'adm-hdg__price'}>
                          {formatToman(BigInt(l.effectivePriceToman))}
                        </span>
                      </td>
                      <td className="adm-tbl__end">{qtyShort(u, l.availableQty)}</td>
                      <td>{settleDays(l.settlementDays)}</td>
                      <td className="adm-tbl__end">{headroom(l.creditHeadroomIrr)}</td>
                      <td className="adm-tbl__end">
                        {!l.eligible ? (
                          <span className="adm-caption">
                            {t(`admin.hedge.ineligible.${l.ineligibleReason ?? 'NOT_ACTIVE'}`)}
                          </span>
                        ) : split ? (
                          <span className="adm-inp adm-hdg__split">
                            <input
                              dir="ltr"
                              inputMode="numeric"
                              aria-label={fillMessage(t('admin.hedge.shareOf'), { name: l.name })}
                              value={split[l.counterpartyId] ?? ''}
                              onChange={(e) =>
                                setSplit({
                                  ...split,
                                  [l.counterpartyId]: digitsOnly(e.target.value),
                                })
                              }
                            />
                          </span>
                        ) : l.suggestedQty === '0' ? (
                          <span className="adm-hdg__none">—</span>
                        ) : (
                          <span className="adm-hdg__share">{qtyShort(u, l.suggestedQty)}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              : candidates.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span className="adm-who">
                        <span className="adm-who__name">{c.name}</span>
                        <span className="adm-who__sub">{`${t(`admin.counterparties.type.${c.type}`)} · ${fillMessage(t('admin.hedge.score'), { n: count(c.score) })}`}</span>
                      </span>
                    </td>
                    <td className="adm-tbl__end">
                      <span className="adm-inp adm-hdg__split">
                        <input
                          dir="ltr"
                          inputMode="numeric"
                          aria-label={fillMessage(t('admin.hedge.quoteOf'), { name: c.name })}
                          value={prices[c.id] ?? ''}
                          onChange={(e) =>
                            setPrices({ ...prices, [c.id]: digitsOnly(e.target.value) })
                          }
                        />
                      </span>
                    </td>
                    <td className="adm-tbl__end">{qtyShort(c.unit, c.maxLot)}</td>
                    <td>{settleDays(c.settlementTerms.settlementDays)}</td>
                    <td className="adm-tbl__end">{headroom(c.creditHeadroomIrr)}</td>
                    <td className="adm-tbl__end">
                      <span className="adm-hdg__none">—</span>
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
        {!proposal && candidates.length === 0 ? (
          <p className="adm-empty adm-card__body">{t('common.empty')}</p>
        ) : null}
      </div>
      {proposal ? (
        <div className="adm-hdg__foot">
          <span className="adm-hdg__sum">
            {split || proposal.averageEffectivePriceToman === null
              ? fillMessage(t('admin.hedge.sumOnly'), {
                  qty: qtyShort(unitOf(proposal.instrument), shareTotal),
                })
              : fillMessage(t('admin.hedge.sum'), {
                  qty: qtyShort(unitOf(proposal.instrument), proposal.suggestedQty),
                  avg: formatToman(BigInt(proposal.averageEffectivePriceToman)),
                  total: formatTomanFromRial(proposal.suggestedTotalIrr),
                })}
          </span>
          <div className="adm-hdg__acts">
            <button
              type="button"
              className="adm-btn adm-btn--secondary"
              onClick={() =>
                setSplit(
                  split
                    ? null
                    : Object.fromEntries(
                        proposal.lines
                          .filter((l) => l.eligible)
                          .map((l) => [
                            l.counterpartyId,
                            l.suggestedQty === '0' ? '' : l.suggestedQty,
                          ]),
                      ),
                )
              }
            >
              {t(split ? 'admin.hedge.splitBack' : 'admin.hedge.split')}
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={shares.length === 0}
              onClick={() => setConfirm(true)}
            >
              <I.CheckIcon size={18} />
              {t('admin.hedge.record')}
            </button>
          </div>
          {proposal.unfilledQty !== '0' ? (
            <Alert
              tone="warning"
              title={`${t('admin.hedge.unfilled')}: ${qtyShort(unitOf(proposal.instrument), proposal.unfilledQty)}`}
            />
          ) : null}
        </div>
      ) : null}
      {proposal && confirm ? (
        <Dialog
          isOpen
          onOpenChange={(o) => (o ? undefined : setConfirm(false))}
          role="alertdialog"
          className="adm-dlg"
          title={t('admin.hedge.record')}
          footer={
            <>
              <button
                type="button"
                className="adm-btn adm-btn--secondary"
                onClick={() => setConfirm(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                disabled={accept.busy || (overriding && reason.trim() === '')}
                onClick={async () => {
                  const body = {
                    ...request,
                    chosenPolicy: policy,
                    purposeCode: purpose,
                    lines: shares,
                    ...(reason.trim() ? { reason: reason.trim() } : {}),
                  };
                  if ((await accept.run('/v1/staff/hedging/proposal/accept', body)) === null)
                    return;
                  setConfirm(false);
                  reset();
                  setPrices({});
                  setQuantity('');
                  onFlash(t('admin.hedge.recorded'));
                }}
              >
                {t('admin.hedge.record')}
              </button>
            </>
          }
        >
          <div className="adm-dlg__body">
            <p className="adm-dlg__text">
              {`${t(`admin.hedge.side.${proposal.side}`)} · ${qtyShort(unitOf(proposal.instrument), shareTotal)} · ${fillMessage(t('admin.hedge.linesN'), { n: count(shares.length) })}`}
            </p>
            <fieldset className="adm-reasons">
              <legend className="adm-field__label">{t('admin.hedge.policyLabel')}</legend>
              {(['BACK_TO_BACK', 'NET'] as const).map((p) => (
                <label key={p} className="adm-reason">
                  <input
                    type="radio"
                    name="hdg-policy"
                    checked={policy === p}
                    onChange={() => setPolicy(p)}
                  />
                  <span>
                    {t(`admin.hedge.policy.${p}`)}
                    {p === proposal.policy ? ` · ${t('admin.hedge.suggested')}` : ''}
                  </span>
                </label>
              ))}
            </fieldset>
            {overriding ? (
              <div className="adm-field">
                <label htmlFor="hdg-reason" className="adm-field__label">
                  {t('admin.hedge.netReason')}
                </label>
                <textarea
                  id="hdg-reason"
                  className="adm-textarea"
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            ) : null}
            <PurposeField value={purpose} onChange={setPurpose} />
            <p className="adm-field__hint">{t('admin.hedge.form.serverComputes')}</p>
            {accept.error ? <Alert tone="danger" title={accept.error} /> : null}
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}

const CASH_TONE: Record<HedgeTradeView['cashLeg']['state'], StatusDotTone> = {
  PENDING: 'warning',
  PAID: 'success',
  RECEIVED: 'success',
  CANCELLED: 'neutral',
};
const GOLD_TONE: Record<HedgeTradeView['goldLeg']['state'], StatusDotTone> = {
  PENDING_DELIVERY: 'warning',
  DELIVERED: 'success',
  DISCREPANCY: 'danger',
  DISCREPANCY_SETTLED: 'success',
  CANCELLED: 'neutral',
};
const STATE_TONE: Record<HedgeTradeView['state'], StatusDotTone> = {
  OPEN: 'warning',
  SETTLED: 'success',
  DISCREPANCY: 'danger',
  CANCELLED: 'neutral',
};

function goldText(tr: HedgeTradeView): string {
  const d = tr.goldLeg.discrepancyQty;
  if (tr.goldLeg.state === 'DISCREPANCY' && d && d !== '0') {
    return `${t('admin.hedge.gold.DISCREPANCY')} ${qtyShort(tr.unit, abs(BigInt(d)))}`;
  }
  return t(`admin.hedge.gold.${tr.goldLeg.state}`);
}

function stateText(tr: HedgeTradeView): string {
  if (tr.state === 'OPEN' && tr.goldLeg.state === 'PENDING_DELIVERY') {
    const owed = qtyShort(tr.unit, tr.goldLeg.expectedQty);
    return fillMessage(
      t(
        tr.goldLeg.direction === 'RECEIVE'
          ? 'admin.hedge.openReceivable'
          : 'admin.hedge.openPayable',
      ),
      { qty: owed },
    );
  }
  return t(`admin.hedge.state.${tr.state}`);
}

function TradesCard({
  counterparties,
  onFlash,
}: {
  counterparties: CounterpartyView[];
  onFlash: (m: string) => void;
}) {
  const q = useStaffQuery<{ trades: HedgeTradeView[]; total: number }>(
    [...HEDGE_KEY, 'trades'],
    '/v1/staff/hedging/trades?limit=50',
  );
  const [manual, setManual] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = q.data?.trades;
  const selected = list?.find((x) => x.id === open) ?? null;
  return (
    <div className="adm-hdg__trades">
      <AdmCard
        titleId="hdg-t"
        title={t('admin.hedge.trades')}
        caption={t('admin.hedge.tradesNote')}
        flushTable
        actions={
          <button
            type="button"
            className="adm-btn adm-btn--secondary adm-btn--sm"
            onClick={() => setManual(true)}
          >
            <I.PlusIcon size={18} />
            {t('admin.hedge.manual')}
          </button>
        }
      >
        {q.isPending ? (
          <TableSkeleton />
        ) : q.isError || !list ? (
          <LoadError error={q.error} />
        ) : (
          <div className="adm-hscroll">
            <table className="adm-tbl adm-hdg__ttbl" aria-label={t('admin.hedge.trades')}>
              <thead>
                <tr>
                  <th scope="col">{t('admin.hedge.col.code')}</th>
                  <th scope="col">{t('admin.hedge.col.side')}</th>
                  <th scope="col">{t('admin.hedge.col.counterparty')}</th>
                  <th scope="col" className="adm-tbl__end">
                    {t('admin.hedge.col.quantity')}
                  </th>
                  <th scope="col" className="adm-tbl__end">
                    {t('admin.hedge.col.price')}
                  </th>
                  <th scope="col">{t('admin.hedge.col.cash')}</th>
                  <th scope="col">{t('admin.hedge.col.gold')}</th>
                  <th scope="col">{t('admin.hedge.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((tr) => (
                  <tr key={tr.id}>
                    <td>
                      <button
                        type="button"
                        className="adm-hdg__code"
                        onClick={() => setOpen(tr.id)}
                      >
                        <bdi>{toPersianDigits(tr.humanCode)}</bdi>
                      </button>
                    </td>
                    <td>{t(`admin.hedge.side.${tr.side}`)}</td>
                    <td>{tr.counterpartyName}</td>
                    <td className="adm-tbl__end">{qtyText(tr.unit, tr.quantity)}</td>
                    <td className="adm-tbl__end">{formatToman(BigInt(tr.priceToman))}</td>
                    <td>
                      <StatusDot tone={CASH_TONE[tr.cashLeg.state]}>
                        {t(`admin.hedge.cash.${tr.cashLeg.state}`)}
                      </StatusDot>
                    </td>
                    <td>
                      <StatusDot tone={GOLD_TONE[tr.goldLeg.state]}>{goldText(tr)}</StatusDot>
                    </td>
                    <td>
                      <StatusDot tone={STATE_TONE[tr.state]}>{stateText(tr)}</StatusDot>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 ? (
              <p className="adm-empty adm-card__body">{t('common.empty')}</p>
            ) : null}
          </div>
        )}
      </AdmCard>
      {manual ? (
        <ManualTradeDialog
          counterparties={counterparties}
          onClose={() => setManual(false)}
          onDone={() => onFlash(t('admin.hedge.recorded'))}
        />
      ) : null}
      {selected ? (
        <TradeDialog tr={selected} onClose={() => setOpen(null)} onFlash={onFlash} />
      ) : null}
    </div>
  );
}

function TradeDialog({
  tr,
  onClose,
  onFlash,
}: {
  tr: HedgeTradeView;
  onClose: () => void;
  onFlash: (m: string) => void;
}) {
  const action = useStaffAction(HEDGE_KEY);
  const [tracking, setTracking] = useState('');
  const [reason, setReason] = useState('');
  const cash = tr.cashLeg.direction === 'PAY' ? 'pay' : 'receive';
  const canSettle = tr.state === 'OPEN' && tr.cashLeg.state === 'PENDING';
  const canCancel = canSettle && tr.goldLeg.state === 'PENDING_DELIVERY';
  const run = async (path: string, body: unknown, done: string) => {
    if ((await action.run(path, body)) === null) return;
    onClose();
    onFlash(done);
  };
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={`${toPersianDigits(tr.humanCode)} · ${tr.counterpartyName}`}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('admin.close')}
          </button>
          {canCancel ? (
            <button
              type="button"
              className="adm-btn adm-btn--danger-soft"
              disabled={action.busy || reason.trim() === ''}
              onClick={() =>
                run(
                  `/v1/staff/hedging/trades/${tr.id}/cancel`,
                  { reason: reason.trim() },
                  t('admin.hedge.cancelled'),
                )
              }
            >
              {t('admin.hedge.cancel')}
            </button>
          ) : null}
          {canSettle ? (
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={action.busy}
              onClick={() =>
                run(
                  `/v1/staff/hedging/trades/${tr.id}/cash/${cash}`,
                  tracking ? { trackingNumber: tracking } : {},
                  t('admin.hedge.settled'),
                )
              }
            >
              {t(cash === 'pay' ? 'admin.hedge.pay' : 'admin.hedge.receive')}
            </button>
          ) : null}
        </>
      }
    >
      <div className="adm-dlg__body">
        <dl className="adm-glance">
          <Glance label={t('admin.hedge.col.side')}>{t(`admin.hedge.side.${tr.side}`)}</Glance>
          <Glance label={t('admin.hedge.col.quantity')}>{qtyText(tr.unit, tr.quantity)}</Glance>
          <Glance
            label={t('admin.hedge.col.price')}
          >{`${formatToman(BigInt(tr.priceToman))} ${t('common.toman')}`}</Glance>
          <Glance
            label={t('admin.hedge.total')}
          >{`${formatTomanFromRial(tr.totalIrr)} ${t('common.toman')}`}</Glance>
          <Glance label={t('admin.hedge.col.cash')}>
            {t(`admin.hedge.cash.${tr.cashLeg.state}`)}
          </Glance>
          <Glance label={t('admin.hedge.col.gold')}>{goldText(tr)}</Glance>
          <Glance label={t('admin.hedge.col.status')}>{stateText(tr)}</Glance>
        </dl>
        {canSettle ? (
          <Field
            id="hdg-track"
            label={t('admin.hedge.tracking')}
            hint={t('admin.hedge.trackingHint')}
          >
            <input
              id="hdg-track"
              dir="ltr"
              inputMode="numeric"
              value={tracking}
              onChange={(e) => setTracking(digitsOnly(e.target.value))}
            />
          </Field>
        ) : null}
        {canCancel ? (
          <div className="adm-field">
            <label htmlFor="hdg-cancel" className="adm-field__label">
              {t('admin.hedge.cancelReason')}
            </label>
            <textarea
              id="hdg-cancel"
              className="adm-textarea"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        ) : null}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

function ManualTradeDialog({
  counterparties,
  onClose,
  onDone,
}: {
  counterparties: CounterpartyView[];
  onClose: () => void;
  onDone: () => void;
}) {
  const action = useStaffAction(HEDGE_KEY);
  const [cp, setCp] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [purpose, setPurpose] = useState<HedgePurposeCode>('BAND_REBALANCE');
  const chosen = counterparties.find((c) => c.id === cp);
  const instrument = chosen?.unit === 'EMAMI_PC' ? 'EMAMI_COIN' : 'GOLD_750';
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={t('admin.hedge.manual')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={action.busy || !chosen || quantity === '' || price === ''}
            onClick={async () => {
              if (
                (await action.run('/v1/staff/hedging/trades', {
                  counterpartyId: cp,
                  side,
                  instrument,
                  quantity,
                  priceToman: price,
                  purposeCode: purpose,
                })) === null
              )
                return;
              onClose();
              onDone();
            }}
          >
            {t('admin.hedge.record')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <Field id="hdg-cp" label={t('admin.hedge.col.counterparty')}>
          <select id="hdg-cp" value={cp} onChange={(e) => setCp(e.target.value)}>
            <option value="">{t('admin.hedge.pickCounterparty')}</option>
            {counterparties
              .filter((c) => c.status !== 'SUSPENDED')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
        <Field id="hdg-side" label={t('admin.hedge.col.side')}>
          <select
            id="hdg-side"
            value={side}
            onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}
          >
            <option value="BUY">{t('admin.hedge.side.BUY')}</option>
            <option value="SELL">{t('admin.hedge.side.SELL')}</option>
          </select>
        </Field>
        <Field id="hdg-q" label={t('admin.hedge.form.quantity')}>
          <input
            id="hdg-q"
            dir="ltr"
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(digitsOnly(e.target.value))}
          />
        </Field>
        <Field id="hdg-pr" label={t('admin.hedge.form.price')}>
          <input
            id="hdg-pr"
            dir="ltr"
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(digitsOnly(e.target.value))}
          />
        </Field>
        <PurposeField value={purpose} onChange={setPurpose} />
        {chosen && quantity !== '' && price !== '' ? (
          <p className="adm-dlg__text">{`${t(`admin.hedge.side.${side}`)} · ${chosen.name} · ${qtyText(chosen.unit, quantity)} · ${formatToman(BigInt(price))} ${t('common.toman')}`}</p>
        ) : null}
        <p className="adm-field__hint">{t('admin.hedge.form.serverComputes')}</p>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}
