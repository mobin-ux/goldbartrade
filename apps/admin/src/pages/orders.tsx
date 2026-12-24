import { STAFF_ORDER_BUCKETS, type StaffOrderBucket, type StaffOrderDetail, type StaffOrderList, type StaffOrderRow } from '@sharghi/contracts';
import {
  fillMessage,
  formatDayLabel,
  formatFeePercent,
  formatGramsFromMg,
  formatMaskedMobile,
  formatPpmPercent,
  formatSignedPercent,
  formatTehranJalali,
  formatToman,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import { Alert, type StatusTone } from '@sharghi/ui';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import * as I from '../icons.js';
import { useRuleText } from '../two-person.js';
import { AdmCard, AdmPageHead, Flash, initials, LoadError, StatusDot, TableSkeleton, toman, useFlash, type StatusDotTone } from './common.js';
import { saveCsv } from './csv.js';
import { shareOf } from './dashboard.js';
import { addDays, tehranToday } from './jalali.js';

export const orderQty = (o: Pick<StaffOrderRow, 'instrument' | 'quantity'>): string =>
  o.instrument === 'GOLD_750' ? `${formatGramsFromMg(BigInt(o.quantity))} ${t('unit.grams')}` : `${toPersianDigits(o.quantity)} ${t('unit.coins')}`;

const sideLabel = (side: 'BUY' | 'SELL'): string => (side === 'BUY' ? t('trade.buy') : t('trade.sell'));

export function orderStateBadge(o: Pick<StaffOrderRow, 'state' | 'autoApproved'>): { tone: StatusTone; label: string } {
  switch (o.state) {
    case 'COMPLETED':
      return { tone: 'success', label: o.autoApproved ? t('admin.orders.completedAuto') : t('admin.orders.completed') };
    case 'REJECTED':
      return { tone: 'danger', label: t('admin.orders.rejected') };
    case 'EXPIRED':
      return { tone: 'neutral', label: t('admin.orders.expired') };
    case 'FAILED':
      return { tone: 'danger', label: t('admin.orders.failed') };
    case 'MANUAL_REVIEW':
      return { tone: 'info', label: t('admin.orders.tab.MANUAL_REVIEW') };
    default:
      return { tone: 'warning', label: t('admin.orders.atDesk') };
  }
}

/** The boards' status dot: done green, rejected or failed red, expired grey, waiting amber. */
export function orderStatus(o: Pick<StaffOrderRow, 'state' | 'autoApproved'>): { tone: StatusDotTone; label: string } {
  const b = orderStateBadge(o);
  return { tone: b.tone === 'info' ? 'warning' : (b.tone as StatusDotTone), label: b.label };
}

/** Buy (gold) / sell (cash) chip of the order tables. */
export function SideChip({ side }: { side: 'BUY' | 'SELL' }) {
  return <span className={`adm-side-chip adm-side-chip--${side === 'BUY' ? 'buy' : 'sell'}`}>{sideLabel(side)}</span>;
}

const approver = (o: StaffOrderRow): string => (o.decidedByName ?? (o.state === 'COMPLETED' && o.autoApproved ? t('admin.orders.system') : '—'));

const PER_PAGE = 10;
type Range = 'today' | '7' | '30' | 'custom' | 'all';
const RANGES: readonly Range[] = ['today', '7', '30', 'custom'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** AdminOrders, drawn as the board: four cards, state chips, asset / side / range filters, search, ten rows a page, CSV export. */
export function OrdersPage() {
  const [bucket, setBucket] = useState<StaffOrderBucket | 'ALL'>('ALL');
  const [instrument, setInstrument] = useState('');
  const [side, setSide] = useState('');
  // the top-bar search lands here as ?q= (order number, name or mobile) and looks at every day
  const fromUrl = useSearch({ strict: false }).q ?? '';
  const [range, setRange] = useState<Range>(fromUrl ? 'all' : 'today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState(fromUrl);
  const [seen, setSeen] = useState(fromUrl);
  if (fromUrl !== seen) {
    setSeen(fromUrl);
    setQ(fromUrl);
    if (fromUrl) setRange('all');
  }
  const search = useDeferredValue(q.trim());
  const [offset, setOffset] = useState(0);
  const flash = useFlash();
  const [exportError, setExportError] = useState(false);

  const today = tehranToday();
  const params = new URLSearchParams();
  if (bucket !== 'ALL') params.set('bucket', bucket);
  if (instrument) params.set('instrument', instrument);
  if (side) params.set('side', side);
  if (range === 'today') params.set('from', today);
  if (range === '7' || range === '30') params.set('from', addDays(today, 1 - Number(range)));
  if (range === 'custom' && DAY.test(from)) params.set('from', from);
  if (range === 'custom' && DAY.test(to)) params.set('to', to);
  if (search) params.set('q', search);
  const filters = params.toString();
  params.set('offset', String(offset));
  params.set('limit', String(PER_PAGE));
  const list = useStaffQuery<StaffOrderList>(['staff-orders', params.toString()], `/v1/staff/orders?${params.toString()}`, { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [['staff-orders']] });

  async function exportCsv() {
    setExportError(false);
    try {
      await saveCsv(`/v1/staff/orders/export.csv${filters ? `?${filters}` : ''}`, 'orders.csv');
      flash.show(t('admin.orders.exported'));
    } catch {
      setExportError(true);
    }
  }
  const reset = (fn: () => void) => {
    fn();
    setOffset(0);
  };
  const d = list.data;

  return (
    <>
      <AdmPageHead title={t('admin.orders')} subtitle={t('admin.orders.subtitle')}>
        <button type="button" className="adm-btn adm-btn--secondary" onClick={() => void exportCsv()}>
          <I.DownloadIcon />
          <span>{t('admin.orders.export')}</span>
        </button>
        <Link to="/desk" className="adm-btn adm-btn--primary">
          <I.DeskIcon size={18} />
          <span>{t('admin.desk')}</span>
        </Link>
      </AdmPageHead>
      {exportError ? <Alert tone="danger" title={t('common.error')} /> : null}
      {d ? <OrderCards d={d} today={range === 'today'} /> : null}

      <section className="adm-card adm-card--list" aria-label={t('admin.orders.listLabel')}>
        <div className="adm-ofilters">
          <div role="radiogroup" aria-label={t('admin.orders.filter')} className="adm-chips">
            {(['ALL', ...STAFF_ORDER_BUCKETS] as const).map((b) => (
              <label key={b} className="adm-chip">
                <input type="radio" name="ost" checked={bucket === b} onChange={() => reset(() => setBucket(b))} />
                <span>
                  {b === 'ALL' ? t('admin.orders.tab.all') : t(`admin.orders.tab.${b}`)}
                  {d ? (
                    <>
                      {' '}
                      <span className="adm-chip__count">{toPersianDigits(b === 'ALL' ? d.counts.all : d.counts[b])}</span>
                    </>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
          <div className="adm-ofilters__tools">
            <label className="adm-osearch">
              <I.SearchIcon size={16} />
              <input
                value={q}
                onChange={(e) => reset(() => setQ(e.target.value))}
                placeholder={t('admin.orders.search')}
                aria-label={t('admin.orders.search')}
              />
            </label>
            <Select width={150} label={t('admin.desk.asset')} value={instrument} onChange={(v) => reset(() => setInstrument(v))}>
              <option value="">{t('admin.orders.allAssets')}</option>
              <option value="GOLD_750">{t('instrument.GOLD_750')}</option>
              <option value="EMAMI_COIN">{t('instrument.EMAMI_COIN')}</option>
            </Select>
            <Select width={140} label={t('admin.orders.sideFilter')} value={side} onChange={(v) => reset(() => setSide(v))}>
              <option value="">{t('admin.orders.bothSides')}</option>
              <option value="BUY">{t('admin.orders.buyOnly')}</option>
              <option value="SELL">{t('admin.orders.sellOnly')}</option>
            </Select>
            <Select width={140} label={t('admin.orders.range')} value={range} onChange={(v) => reset(() => setRange(v as Range))}>
              {[...RANGES, ...(range === 'all' ? (['all'] as const) : [])].map((r) => (
                <option key={r} value={r}>
                  {t(`admin.orders.range.${r}`)}
                </option>
              ))}
            </Select>
            {range === 'custom' ? (
              <>
                <input className="adm-oinput" dir="ltr" aria-label={t('admin.orders.from')} placeholder={addDays(today, -6)} value={from} onChange={(e) => reset(() => setFrom(e.target.value))} />
                <input className="adm-oinput" dir="ltr" aria-label={t('admin.orders.toDate')} placeholder={today} value={to} onChange={(e) => reset(() => setTo(e.target.value))} />
              </>
            ) : null}
          </div>
        </div>

        {list.isPending ? (
          <TableSkeleton />
        ) : list.isError || !d ? (
          <LoadError error={list.error} />
        ) : (
          <>
            <div className="adm-hscroll">
              <table className="adm-tbl" aria-label={t('admin.orders.listLabel')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.desk.number')}</th>
                    <th scope="col">{t('admin.customer')}</th>
                    <th scope="col">{t('admin.desk.type')}</th>
                    <th scope="col" className="adm-o2">
                      {t('admin.desk.asset')}
                    </th>
                    <th scope="col" className="adm-tbl__end">
                      {t('admin.desk.quantity')}
                    </th>
                    <th scope="col" className="adm-tbl__end adm-o1">
                      {t('admin.orders.lockedPrice')}
                    </th>
                    <th scope="col" className="adm-tbl__end">
                      {t('admin.orders.totalToman')}
                    </th>
                    <th scope="col" className="adm-o2">
                      {t('admin.orders.approver')}
                    </th>
                    <th scope="col" className="adm-tbl__end">
                      {t('admin.orders.hour')}
                    </th>
                    <th scope="col">{t('admin.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.orders.map((o) => {
                    const st = orderStatus(o);
                    return (
                      <tr key={o.id}>
                        <td>
                          <Link to="/orders/$id" params={{ id: o.id }} className="adm-tbl__link adm-tbl__link--strong">
                            <bdi>{o.humanCode}</bdi>
                          </Link>
                        </td>
                        <td>
                          <span className="adm-who">
                            <span className="adm-who__name">{o.customerName ?? o.customerId.slice(-8)}</span>
                            <span className="adm-who__sub">
                              <span dir="ltr">{formatMaskedMobile(o.customerMobileMasked)}</span>
                            </span>
                          </span>
                        </td>
                        <td>
                          <SideChip side={o.side} />
                        </td>
                        <td className="adm-o2">{t(`instrument.short.${o.instrument}` as const)}</td>
                        <td className="adm-tbl__end">{orderQty(o)}</td>
                        <td className="adm-tbl__end adm-o1">
                          <span className="adm-tbl__mid">{formatToman(BigInt(o.priceToman))}</span>
                        </td>
                        <td className="adm-tbl__end">
                          <span className="adm-tbl__strong">{toman(o.totalIrr)}</span>
                        </td>
                        <td className="adm-o2">{approver(o)}</td>
                        <td className="adm-tbl__end">{formatTehranJalali(new Date(o.createdAt), 'HH:mm')}</td>
                        <td>
                          <StatusDot tone={st.tone}>{st.label}</StatusDot>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {d.orders.length === 0 ? <p className="adm-empty adm-card__body">{t('common.empty')}</p> : null}
            </div>
            <Pager total={d.total} offset={offset} today={range === 'today'} onOffset={setOffset} />
          </>
        )}
      </section>
      <Flash message={flash.message} />
    </>
  );
}

/** The boards' 40px select with the chevron on the start side. */
export function Select({
  width,
  label,
  value,
  onChange,
  disabled = false,
  children,
}: {
  width: number;
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="adm-oselect" style={{ inlineSize: width }}>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <span className="adm-oselect__icon" aria-hidden="true">
        <I.ChevronDownIcon />
      </span>
    </span>
  );
}

function OrderCards({ d, today }: { d: StaffOrderList; today: boolean }) {
  const k = d.kpis;
  const net = BigInt(k.completedBuyMg) - BigInt(k.completedSellMg);
  const notDone = d.counts.NOT_DONE;
  const rate = shareOf(notDone, d.counts.all);
  const done = k.completedBuys + k.completedSells;
  return (
    <div className="adm-ocards">
      <OrderCard
        label={today ? t('admin.orders.today') : t('admin.orders.inRange')}
        value={toPersianDigits(d.counts.all)}
        hint={fillMessage(t('admin.orders.buysSells'), { buys: toPersianDigits(k.buys), sells: toPersianDigits(k.sells) })}
      />
      <OrderCard
        label={t('admin.orders.value')}
        value={toman(k.completedValueIrr)}
        unit={t('common.toman')}
        hint={fillMessage(t('admin.orders.completedCount'), { n: toPersianDigits(done) })}
      />
      <OrderCard
        label={t('admin.orders.netBuy')}
        value={`${net < 0n ? '−' : ''}${formatGramsFromMg(net < 0n ? -net : net)}`}
        unit={t('unit.grams')}
        hint={fillMessage(t('admin.orders.netBuyHint'), { buy: formatGramsFromMg(BigInt(k.completedBuyMg)), sell: formatGramsFromMg(BigInt(k.completedSellMg)) })}
      />
      <OrderCard
        label={t('admin.orders.notDoneRate')}
        value={rate === null ? '—' : formatPpmPercent(rate)}
        hint={[
          fillMessage(t('admin.orders.notDoneHint'), {
            rejected: toPersianDigits(k.rejected),
            expired: toPersianDigits(k.expired),
            supervisory: toPersianDigits(k.supervisoryEscalations),
          }),
          k.failed > 0 ? fillMessage(t('admin.orders.failedHint'), { n: toPersianDigits(k.failed) }) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      />
    </div>
  );
}

/** A KPI card of the boards (label, 22/800 figure with unit, 12/18 hint). */
export function OrderCard({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint?: string }) {
  return (
    <div className="adm-ocard">
      <span className="adm-ocard__label">{label}</span>
      <span className="adm-ocard__value">
        <span className="adm-ocard__num">{value}</span>
        {unit ? <span className="adm-ocard__unit">{unit}</span> : null}
      </span>
      {hint ? <span className="adm-ocard__hint">{hint}</span> : null}
    </div>
  );
}

function Pager({ total, offset, today, onOffset }: { total: number; offset: number; today: boolean; onOffset: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.floor(offset / PER_PAGE) + 1;
  return (
    <div className="adm-pager">
      <span className="adm-caption">
        {fillMessage(t('admin.orders.showingLine'), {
          from: toPersianDigits(total === 0 ? 0 : offset + 1),
          to: toPersianDigits(Math.min(offset + PER_PAGE, total)),
          total: toPersianDigits(total),
          what: today ? t('admin.orders.whatToday') : t('admin.orders.what'),
        })}
      </span>
      <div className="adm-pager__nav">
        <button
          type="button"
          className="adm-iconbtn"
          aria-label={t('admin.orders.prevPage')}
          title={t('admin.orders.prevPage')}
          disabled={offset === 0}
          onClick={() => onOffset(Math.max(0, offset - PER_PAGE))}
        >
          <I.ChevronStartIcon />
        </button>
        <span className="adm-pager__page">{fillMessage(t('admin.orders.page'), { page: toPersianDigits(page), pages: toPersianDigits(pages) })}</span>
        <button
          type="button"
          className="adm-iconbtn"
          aria-label={t('admin.orders.nextPage')}
          title={t('admin.orders.nextPage')}
          disabled={offset + PER_PAGE >= total}
          onClick={() => onOffset(offset + PER_PAGE)}
        >
          <I.ChevronIcon />
        </button>
      </div>
    </div>
  );
}

const accountName = (l: { ownerType: string; accountKind: string; unit: string }): string => {
  const byUnit = `ledgerAccount.${l.ownerType}.${l.accountKind}.${l.unit}`;
  const named = tDynamic(byUnit);
  return named === byUnit ? tDynamic(`ledgerAccount.${l.ownerType}.${l.accountKind}`) : named;
};
const amountText = (amount: string): string => toPersianDigits(BigInt(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));

/** AdminOrderDetail: summary, ledger journals and timeline; the customer, checks at approval and internal notes. */
export function OrderDetailPage() {
  const rule = useRuleText();
  const { id } = useParams({ strict: false }) as { id: string };
  const key = ['staff-order', id] as const;
  const detail = useStaffQuery<StaffOrderDetail>(key, `/v1/staff/orders/${id}`, { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [key] });
  const flash = useFlash();
  if (detail.isPending) {
    return (
      <>
        <AdmPageHead title={t('admin.orderDetail.title')} />
        <TableSkeleton />
      </>
    );
  }
  if (detail.isError) {
    return (
      <>
        <AdmPageHead title={t('admin.orderDetail.title')} />
        <LoadError error={detail.error} />
      </>
    );
  }
  const d = detail.data;
  const o = d.order;
  const status = orderStatus(o);
  const created = new Date(o.createdAt);
  const asset = t(`instrument.${o.instrument}` as const);
  return (
    <>
      <div className="adm-head">
        <div className="adm-head__text">
          <Link to="/orders" className="adm-back">
            <I.BackIcon />
            <span>{t('admin.orders')}</span>
          </Link>
          <div className="adm-head__title-row">
            <h1 className="adm-head__title">{fillMessage(t('admin.orderDetail.heading'), { no: o.humanCode })}</h1>
            <StatusDot tone={status.tone}>{o.state === 'COMPLETED' && !o.autoApproved ? t('admin.orderDetail.completed') : status.label}</StatusDot>
          </div>
          <p className="adm-head__sub">{`${formatDayLabel(created)} ${formatTehranJalali(created, 'HH:mm')} · ${sideLabel(o.side)} ${orderQty(o)} ${asset}`}</p>
        </div>
        <div className="adm-actions">
          <button
            type="button"
            className="adm-btn adm-btn--secondary"
            onClick={() => {
              flash.show(t('admin.orderDetail.printed'));
              window.print();
            }}
          >
            <I.PrintIcon />
            <span>{t('admin.orderDetail.print')}</span>
          </button>
          <Link to="/approvals" className="adm-btn adm-btn--secondary">
            <I.PencilIcon />
            <span>{t('admin.orderDetail.correction')}</span>
          </Link>
        </div>
      </div>

      <div className="adm-split">
        <div className="adm-stack">
          <AdmCard titleId="os-t" title={t('admin.orderDetail.summary')}>
            <div className="adm-card__body">
              <dl className="adm-glance">
                <Glance label={t('admin.customer')}>
                  <Link to="/customers/$id" params={{ id: o.customerId }} className="adm-od__link">
                    {o.customerName ?? o.customerId.slice(-8)}
                  </Link>
                </Glance>
                <Glance label={t('admin.orderDetail.typeAsset')}>{`${sideLabel(o.side)} · ${asset}`}</Glance>
                <Glance label={t('admin.desk.quantity')}>{orderQty(o)}</Glance>
                <Glance label={t(`admin.orderDetail.lockedPrice.${o.side}` as const)}>{`${formatToman(BigInt(o.priceToman))} ${t('common.toman')}`}</Glance>
                <Glance label={t('admin.orderDetail.value')}>{`${toman(o.notionalIrr)} ${t('common.toman')}`}</Glance>
                <Glance label={fillMessage(t('admin.orderDetail.feeRate'), { rate: formatFeePercent(o.feePpm) })}>{`${toman(o.feeIrr)} ${t('common.toman')}`}</Glance>
                <Glance label={o.side === 'SELL' ? t('admin.orderDetail.netCredit') : t('admin.orderDetail.netDebit')}>
                  <span className="adm-od__total">{`${toman(o.totalIrr)} ${t('common.toman')}`}</span>
                </Glance>
                <Glance label={t('admin.orderDetail.quoteId')}>
                  <span dir="ltr">{d.quote.humanCode}</span>
                  {` · ${fillMessage(t('admin.orderDetail.validity'), { secs: toPersianDigits(quoteSeconds(d.quote)) })}`}
                </Glance>
                {d.idempotencyKey ? (
                  <Glance label={t('admin.orderDetail.idemKey')}>
                    <span dir="ltr" title={d.idempotencyKey}>{`${d.idempotencyKey.slice(0, 8)}…${d.idempotencyKey.slice(-4)}`}</span>
                  </Glance>
                ) : null}
                {o.rejectReasonCode ? <Glance label={t('trade.reason')}>{tDynamic(`orderReject.${o.rejectReasonCode}`)}</Glance> : null}
                {d.rejectNote ? <Glance label={t('admin.orderDetail.internalNote')}>{d.rejectNote}</Glance> : null}
              </dl>
            </div>
          </AdmCard>

          {d.journals.length === 0 ? (
            <AdmCard titleId="lg-t" title={t('admin.orderDetail.journal')} caption={t('admin.orderDetail.ledgerNote')}>
              <div className="adm-card__body">
                <p className="adm-empty">{t('admin.orderDetail.noJournal')}</p>
              </div>
            </AdmCard>
          ) : (
            d.journals.map((j, n) => (
              <JournalCard key={j.id} titleId={`lg-t-${n}`} journal={j} customerName={o.customerName} />
            ))
          )}

          <AdmCard titleId="tl-t" title={t('admin.orderDetail.timeline')}>
            <div className="adm-card__body">
              <Timeline d={d} />
            </div>
          </AdmCard>
        </div>

        <div className="adm-stack">
          <AdmCard titleId="cu-t" title={t('admin.customer')}>
            <div className="adm-card__body">
              <Link to="/customers/$id" params={{ id: o.customerId }} className="adm-od__who">
                <span className="adm-od__avatar" aria-hidden="true">
                  {initials(o.customerName)}
                </span>
                <span className="adm-od__who-text">
                  <span className="adm-od__who-name">{o.customerName ?? o.customerId.slice(-8)}</span>
                  <span className="adm-od__who-sub">
                    {`${t(`level.${o.kycLevel}` as const)} · ${fillMessage(t('admin.orderDetail.memberSince'), { date: formatTehranJalali(new Date(o.customerSince), 'MMMM yyyy') })}`}
                  </span>
                </span>
                <I.ChevronIcon />
              </Link>
              <dl className="adm-glance">
                <Glance label={t('admin.orderDetail.walletIrr')}>{`${toman(d.wallet.irr)} ${t('common.toman')}`}</Glance>
                <Glance label={t('instrument.GOLD_750')}>{orderQty({ instrument: 'GOLD_750', quantity: d.wallet.goldMg })}</Glance>
                <Glance label={t('instrument.EMAMI_COIN')}>{orderQty({ instrument: 'EMAMI_COIN', quantity: d.wallet.coins })}</Glance>
              </dl>
            </div>
          </AdmCard>

          <AdmCard titleId="sn-t" title={t('admin.orderDetail.checks')}>
            <div className="adm-card__body adm-card__body--flush">
              <ApprovalChecks d={d} />
            </div>
          </AdmCard>

          <NotesCard id={o.id} notes={d.notes} invalidate={key} onAdded={() => flash.show(t('admin.orderDetail.noteAdded'))} />
        </div>
      </div>
      <p className="adm-caption">{rule('admin.orderDetail.reversalNote')}</p>
      <Flash message={flash.message} />
    </>
  );
}

export function Glance({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="adm-glance__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The quote's validity in whole seconds (lock to expiry). */
function quoteSeconds(q: { createdAt: string; expiresAt: string }): number {
  return Math.round((Date.parse(q.expiresAt) - Date.parse(q.createdAt)) / 1000);
}

/** Each unit of a journal nets to zero on its own (brief §7). */
function balanced(lines: StaffOrderDetail['journals'][number]['lines']): boolean {
  const net = new Map<string, bigint>();
  for (const l of lines) net.set(l.unit, (net.get(l.unit) ?? 0n) + (l.side === 'debit' ? BigInt(l.amount) : -BigInt(l.amount)));
  return [...net.values()].every((v) => v === 0n);
}

function JournalCard({ titleId, journal: j, customerName }: { titleId: string; journal: StaffOrderDetail['journals'][number]; customerName: string | null }) {
  const ok = balanced(j.lines);
  return (
    <AdmCard
      titleId={titleId}
      title={fillMessage(t('admin.orderDetail.journalNo'), { no: toPersianDigits(j.humanNumber) })}
      caption={t('admin.orderDetail.ledgerNote')}
      flushTable
      actions={<span className={`adm-tag ${ok ? 'adm-tag--success' : 'adm-tag--danger'}`}>{ok ? t('admin.orderDetail.balanced') : t('admin.orderDetail.unbalanced')}</span>}
    >
      <div className="adm-hscroll">
        <table className="adm-tbl" aria-label={t('admin.orderDetail.journal')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.orderDetail.account')}</th>
              <th scope="col" className="adm-tbl__end">{t('admin.orderDetail.debit')}</th>
              <th scope="col" className="adm-tbl__end">{t('admin.orderDetail.credit')}</th>
              <th scope="col">{t('admin.orderDetail.unit')}</th>
            </tr>
          </thead>
          <tbody>
            {j.lines.map((l, i) => (
              <tr key={i}>
                <td>{`${accountName(l)}${l.ownerType === 'customer' && customerName ? ` · ${customerName}` : ''}`}</td>
                <td className="adm-tbl__end">{l.side === 'debit' ? amountText(l.amount) : '—'}</td>
                <td className="adm-tbl__end">{l.side === 'credit' ? amountText(l.amount) : '—'}</td>
                <td>{tDynamic(`ledgerUnit.${l.unit}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdmCard>
  );
}

/** The reserved amount of the `reserved` event, in the order's own terms. */
function heldText(data: Record<string, unknown>): string {
  const amount = typeof data['amount'] === 'string' ? BigInt(data['amount']) : null;
  if (amount === null) return '';
  if (data['unit'] === 'XAU750_MG') return orderQty({ instrument: 'GOLD_750', quantity: amount.toString() });
  if (data['unit'] === 'EMAMI_PC') return orderQty({ instrument: 'EMAMI_COIN', quantity: amount.toString() });
  return `${toman(amount.toString())} ${t('common.toman')}`;
}

/** Signed market move as the desk shows it (customer buy: up is against the company). */
function moveText(side: 'BUY' | 'SELL', adversePpm: string): string {
  const adverse = BigInt(adversePpm);
  return formatSignedPercent((side === 'BUY' ? adverse : -adverse) / 100n);
}

function Timeline({ d }: { d: StaffOrderDetail }) {
  const o = d.order;
  const hms = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm:ss');
  const placedAt = d.timeline.find((e) => e.kind === 'reserved')?.createdAt ?? o.createdAt;
  const journalNo = (journalId: unknown): string | null => {
    const j = d.journals.find((x) => x.id === journalId);
    return j ? toPersianDigits(j.humanNumber) : null;
  };
  const items = d.timeline.map((e) => {
    const time = hms(e.createdAt);
    switch (e.kind) {
      case 'quote_locked':
        return {
          title: tDynamic('orderEvent.quote_locked'),
          sub: fillMessage(t('admin.orderDetail.tl.quote'), {
            time,
            price: formatToman(BigInt(o.priceToman)),
            secs: toPersianDigits(quoteSeconds(d.quote)),
          }),
        };
      case 'reserved':
        return {
          title: fillMessage(t('admin.orderDetail.tl.reserved'), { amount: heldText(e.data) }),
          sub: fillMessage(t('admin.orderDetail.tl.deadline'), { time, deadline: hms(o.reviewDeadline) }),
        };
      case 'queued': {
        const flags = (e.data['riskFlags'] ?? {}) as Record<string, unknown>;
        const reasons = [
          flags['OVER_AUTO_CAP'] === true ? t('admin.desk.overCap') : null,
          flags['OVER_SESSION_CAP'] === true ? t('admin.desk.sessionCap') : null,
          flags['PRICE_MOVE'] === true ? t('admin.desk.priceMove') : null,
          flags['CUSTOMER_WATCH'] === true ? t('admin.desk.customerWatch') : null,
        ].filter(Boolean);
        return { title: tDynamic('orderEvent.queued'), sub: reasons.length ? reasons.join('، ') : time };
      }
      case 'claim':
        return { title: e.actorName ? fillMessage(t('admin.orderDetail.tl.claim'), { name: e.actorName }) : tDynamic('orderEvent.claim'), sub: time };
      case 'approve': {
        const secs = Math.max(0, Math.round((Date.parse(e.createdAt) - Date.parse(placedAt)) / 1000));
        const parts = [time, fillMessage(t('admin.orderDetail.tl.after'), { secs: toPersianDigits(secs) })];
        if (typeof e.data['adverseMovePpm'] === 'string') parts.push(fillMessage(t('admin.orderDetail.tl.move'), { move: moveText(o.side, e.data['adverseMovePpm']) }));
        return { title: tDynamic('orderEvent.approve'), sub: parts.join(' · ') };
      }
      case 'complete': {
        const no = journalNo(e.data['journalId']);
        return { title: tDynamic('orderEvent.complete'), sub: no ? `${time} · ${fillMessage(t('admin.orderDetail.tl.journal'), { no })}` : time };
      }
      default:
        return { title: `${tDynamic(`orderEvent.${e.kind}`)}${e.actorName ? ` · ${e.actorName}` : ''}`, sub: time };
    }
  });
  return (
    <ol className="adm-tl">
      {items.map((it, i) => (
        <li key={i} className="adm-tl__item">
          <span className="adm-tl__line" aria-hidden="true" />
          <span className="adm-tl__dot" aria-hidden="true" />
          <span className="adm-tl__text">
            <span className="adm-tl__title">{it.title}</span>
            <span className="adm-tl__sub">{it.sub}</span>
          </span>
        </li>
      ))}
      <li className="adm-tl__item adm-tl__item--pending">
        <span className="adm-tl__dot" aria-hidden="true" />
        <span className="adm-tl__text">
          <span className="adm-tl__title">{t('admin.orderDetail.supervisory')}</span>
          <span className="adm-tl__sub">{d.supervisoryEnabled ? t('admin.orderDetail.supervisoryOn') : t('admin.orderDetail.supervisoryOff')}</span>
        </span>
      </li>
    </ol>
  );
}

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div className="adm-od__check">
      <span className={ok ? 'adm-od__check-ok' : 'adm-od__check-bad'}>{ok ? <I.CheckCircleIcon /> : <I.AlertCircleIcon size={18} />}</span>
      <span className="adm-od__check-text">{children}</span>
    </div>
  );
}

function ApprovalChecks({ d }: { d: StaffOrderDetail }) {
  const o = d.order;
  const c = d.approvalChecks;
  if (!c) {
    if (o.state === 'COMPLETED' && o.autoApproved) return <Check ok>{t('admin.orderDetail.checkAuto')}</Check>;
    return <p className="adm-empty adm-od__none">{t('admin.orderDetail.checkNone')}</p>;
  }
  const enough = (ok: boolean): string => (ok ? t('admin.desk.enough') : t('admin.desk.notEnough'));
  return (
    <>
      {c.freeLiquidityIrr !== null ? (
        <Check ok={BigInt(c.freeLiquidityIrr) >= BigInt(o.totalIrr)}>
          {fillMessage(t('admin.orderDetail.checkLiquidity'), {
            amount: toman(c.freeLiquidityIrr),
            verdict: enough(BigInt(c.freeLiquidityIrr) >= BigInt(o.totalIrr)),
          })}
        </Check>
      ) : null}
      {c.capacity !== null ? (
        <Check ok={BigInt(c.capacity) >= BigInt(o.quantity)}>
          {fillMessage(t('admin.orderDetail.checkCapacity'), {
            qty: orderQty({ instrument: o.instrument, quantity: c.capacity }),
            verdict: enough(BigInt(c.capacity) >= BigInt(o.quantity)),
          })}
        </Check>
      ) : null}
      {c.adverseMovePpm !== null && c.tolerancePpm !== null ? (
        <Check ok={!c.outOfTolerance}>
          {fillMessage(t(c.outOfTolerance ? 'admin.orderDetail.checkMoveOut' : 'admin.orderDetail.checkMoveIn'), {
            move: moveText(o.side, c.adverseMovePpm),
            tol: formatPpmPercent(c.tolerancePpm),
          })}
        </Check>
      ) : null}
    </>
  );
}

function NotesCard({
  id,
  notes,
  invalidate,
  onAdded,
}: {
  id: string;
  notes: StaffOrderDetail['notes'];
  invalidate: readonly unknown[];
  onAdded: () => void;
}) {
  const action = useStaffAction(invalidate);
  const [text, setText] = useState('');
  async function add() {
    if (!text.trim()) return;
    const res = await action.run(`/v1/staff/orders/${id}/notes`, { text: text.trim() });
    if (res) {
      setText('');
      onAdded();
    }
  }
  return (
    <AdmCard titleId="nt-t" title={t('admin.orderDetail.internalNote')}>
      <div className="adm-card__body">
        {notes.map((n, i) => (
          <div key={i} className="adm-od__note">
            <span className="adm-od__note-avatar" aria-hidden="true">
              {initials(n.authorName)}
            </span>
            <div className="adm-od__note-text">
              <span className="adm-od__note-meta">{`${n.authorName ?? '—'} · ${formatTehranJalali(new Date(n.createdAt), 'HH:mm')}`}</span>
              <span className="adm-od__note-body">{n.text}</span>
            </div>
          </div>
        ))}
        <textarea
          className="adm-textarea adm-od__note-input"
          aria-label={t('admin.orderDetail.noteLabel')}
          rows={2}
          maxLength={1000}
          placeholder={t('admin.orderDetail.notePlaceholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
        <button type="button" className="adm-btn adm-btn--secondary adm-od__note-add" disabled={action.busy} onClick={() => void add()}>
          <span>{t('admin.orderDetail.addNote')}</span>
        </button>
      </div>
    </AdmCard>
  );
}
