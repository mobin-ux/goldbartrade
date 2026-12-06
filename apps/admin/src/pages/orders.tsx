import { STAFF_ORDER_BUCKETS, type StaffOrderBucket, type StaffOrderDetail, type StaffOrderList, type StaffOrderRow } from '@sharghi/contracts';
import { formatGramsFromMg, formatTehranJalali, formatToman, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, SummaryRow, TextField, type StatusTone } from '@sharghi/ui';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { staffText, useStaffQuery, useStaffStream } from '../api.js';
import { AdminPage, Badge, LoadError, TableSkeleton, toman, when } from './common.js';

const PAGE_SIZE = 50;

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

const approver = (o: StaffOrderRow): string => (o.decidedByName ?? (o.state === 'COMPLETED' && o.autoApproved ? t('admin.orders.system') : '—'));

/** AdminOrders: server-side filters (tab, asset, side, Tehran day range, code), pagination, CSV export. */
export function OrdersPage() {
  const [bucket, setBucket] = useState<StaffOrderBucket | 'ALL'>('ALL');
  const [instrument, setInstrument] = useState('');
  const [side, setSide] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // the top-bar search lands here as ?q= (order number or tracking code)
  const fromUrl = useSearch({ strict: false }).q ?? '';
  const [q, setQ] = useState(fromUrl);
  const [search, setSearch] = useState(fromUrl);
  const [seen, setSeen] = useState(fromUrl);
  if (fromUrl !== seen) {
    setSeen(fromUrl);
    setQ(fromUrl);
    setSearch(fromUrl);
  }
  const [offset, setOffset] = useState(0);
  const params = new URLSearchParams();
  if (bucket !== 'ALL') params.set('bucket', bucket);
  if (instrument) params.set('instrument', instrument);
  if (side) params.set('side', side);
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) params.set('from', from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) params.set('to', to);
  if (search) params.set('q', search);
  const filters = params.toString();
  params.set('offset', String(offset));
  params.set('limit', String(PAGE_SIZE));
  const list = useStaffQuery<StaffOrderList>(['staff-orders', params.toString()], `/v1/staff/orders?${params.toString()}`, { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [['staff-orders']] });
  const [exportError, setExportError] = useState(false);

  async function exportCsv() {
    setExportError(false);
    try {
      const csv = await staffText(`/v1/staff/orders/export.csv${filters ? `?${filters}` : ''}`);
      const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'orders.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(true);
    }
  }

  const reset = (fn: () => void) => {
    fn();
    setOffset(0);
  };

  return (
    <AdminPage
      title={t('admin.orders')}
      actions={
        <div className="admin__actions">
          <Button size="sm" variant="secondary" onPress={() => void exportCsv()}>{t('admin.orders.export')}</Button>
          <Link to="/desk" className="sg-t-body-strong">{t('admin.desk')}</Link>
        </div>
      }
    >
      <p className="sg-t-body admin__muted">{t('admin.orders.subtitle')}</p>
      {exportError ? <Alert tone="danger" title={t('common.error')} /> : null}
      {list.data ? (
        <div className="admin__grid">
          <div className="admin__panel">
            <span className="sg-t-caption admin__muted">{t('admin.orders.today')}</span>
            <span className="sg-t-title">{toPersianDigits(list.data.counts.all)}</span>
            <span className="sg-t-caption">
              {toPersianDigits(list.data.kpis.completedBuys)} {t('trade.buy')} · {toPersianDigits(list.data.kpis.completedSells)} {t('trade.sell')}
            </span>
          </div>
          <div className="admin__panel">
            <span className="sg-t-caption admin__muted">{t('admin.orders.value')}</span>
            <span className="sg-t-title">{toman(list.data.kpis.completedValueIrr)} {t('common.toman')}</span>
          </div>
        </div>
      ) : null}

      <div className="admin__actions" role="tablist" aria-label={t('admin.orders')}>
        {(['ALL', ...STAFF_ORDER_BUCKETS] as const).map((b) => (
          <Button key={b} size="sm" variant={bucket === b ? 'primary' : 'secondary'} onPress={() => reset(() => setBucket(b))}>
            {b === 'ALL' ? t('admin.orders.tab.all') : t(`admin.orders.tab.${b}`)}
            {list.data ? ` ${toPersianDigits(b === 'ALL' ? list.data.counts.all : list.data.counts[b])}` : ''}
          </Button>
        ))}
      </div>
      <form
        className="admin__search admin__actions"
        onSubmit={(e) => {
          e.preventDefault();
          reset(() => setSearch(q.trim()));
        }}
      >
        <select className="admin__select" aria-label={t('admin.desk.asset')} value={instrument} onChange={(e) => reset(() => setInstrument(e.target.value))}>
          <option value="">{t('admin.orders.allAssets')}</option>
          <option value="GOLD_750">{t('instrument.GOLD_750')}</option>
          <option value="EMAMI_COIN">{t('instrument.EMAMI_COIN')}</option>
        </select>
        <select className="admin__select" aria-label={t('admin.desk.type')} value={side} onChange={(e) => reset(() => setSide(e.target.value))}>
          <option value="">{t('admin.orders.bothSides')}</option>
          <option value="BUY">{t('admin.orders.buyOnly')}</option>
          <option value="SELL">{t('admin.orders.sellOnly')}</option>
        </select>
        <TextField label={t('admin.orders.from')} value={from} onChange={(v) => reset(() => setFrom(v))} inputDir="ltr" placeholder="2026-11-23" />
        <TextField label={t('admin.orders.toDate')} value={to} onChange={(v) => reset(() => setTo(v))} inputDir="ltr" placeholder="2026-11-23" />
        <TextField label={t('admin.orders.search')} value={q} onChange={setQ} inputDir="ltr" />
      </form>

      {list.isPending ? <TableSkeleton /> : list.isError ? <LoadError /> : (
        <>
          <div className="admin__table-wrap">
            <table className="admin__table">
              <thead>
                <tr>
                  <th>{t('admin.desk.number')}</th>
                  <th>{t('admin.customer')}</th>
                  <th>{t('admin.desk.type')}</th>
                  <th>{t('admin.desk.asset')}</th>
                  <th>{t('admin.desk.quantity')}</th>
                  <th>{t('admin.orders.lockedPrice')}</th>
                  <th>{t('admin.orders.totalToman')}</th>
                  <th>{t('admin.orders.approver')}</th>
                  <th>{t('admin.orders.hour')}</th>
                  <th>{t('admin.status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.data.orders.map((o) => {
                  const b = orderStateBadge(o);
                  return (
                    <tr key={o.id}>
                      <td className="sg-ltr"><Link to="/orders/$id" params={{ id: o.id }}>{o.humanCode}</Link></td>
                      <td>{o.customerName ?? o.customerId.slice(-8)}</td>
                      <td>{sideLabel(o.side)}</td>
                      <td>{t(`instrument.${o.instrument}` as const)}</td>
                      <td>{orderQty(o)}</td>
                      <td>{formatToman(BigInt(o.priceToman))}</td>
                      <td>{toman(o.totalIrr)}</td>
                      <td>{approver(o)}</td>
                      <td>{formatTehranJalali(new Date(o.createdAt), 'HH:mm')}</td>
                      <td><Badge tone={b.tone}>{b.label}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.data.orders.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
          </div>
          <div className="admin__actions">
            <span className="sg-t-caption admin__muted">
              {t('admin.orders.showing')} {toPersianDigits(list.data.total === 0 ? 0 : offset + 1)} {t('admin.orders.to')} {toPersianDigits(Math.min(offset + PAGE_SIZE, list.data.total))} {t('admin.orders.of')} {toPersianDigits(list.data.total)}
            </span>
            <Button size="sm" variant="secondary" isDisabled={offset === 0} onPress={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>{t('admin.orders.prev')}</Button>
            <Button size="sm" variant="secondary" isDisabled={offset + PAGE_SIZE >= list.data.total} onPress={() => setOffset(offset + PAGE_SIZE)}>{t('admin.orders.next')}</Button>
          </div>
        </>
      )}
    </AdminPage>
  );
}

const accountName = (l: { ownerType: string; accountKind: string }): string => tDynamic(`ledgerAccount.${l.ownerType}.${l.accountKind}`);
const amountText = (amount: string): string => toPersianDigits(BigInt(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));

/** AdminOrderDetail: summary, quote, timeline, every order journal as a balanced ledger preview. */
export function OrderDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const detail = useStaffQuery<StaffOrderDetail>(['staff-order', id], `/v1/staff/orders/${id}`, { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [['staff-order', id]] });
  if (detail.isPending) return <AdminPage title={t('admin.orderDetail.title')}><TableSkeleton /></AdminPage>;
  if (detail.isError) return <AdminPage title={t('admin.orderDetail.title')}><LoadError /></AdminPage>;
  const d = detail.data;
  const o = d.order;
  const b = orderStateBadge(o);
  return (
    <AdminPage title={`${t('admin.orderDetail.title')} ${o.humanCode}`} actions={<Link to="/orders" className="sg-t-body-strong">{t('admin.orders')}</Link>}>
      <p className="sg-t-body">
        <Badge tone={b.tone}>{b.label}</Badge> {when(o.createdAt)} · {sideLabel(o.side)} {orderQty(o)} {t(`instrument.${o.instrument}` as const)}
      </p>
      <div className="admin__grid">
        <div className="admin__panel admin__stack">
          <h2 className="sg-t-title">{t('admin.orderDetail.summary')}</h2>
          <SummaryRow label={t('admin.customer')} value={<Link to="/customers/$id" params={{ id: o.customerId }}>{o.customerName ?? o.customerId.slice(-8)}</Link>} />
          <SummaryRow label={t('admin.orderDetail.typeAsset')} value={`${sideLabel(o.side)} · ${t(`instrument.${o.instrument}` as const)}`} />
          <SummaryRow label={t('admin.desk.quantity')} value={orderQty(o)} />
          <SummaryRow label={t('admin.orders.lockedPrice')} value={`${formatToman(BigInt(o.priceToman))} ${t('common.toman')}`} />
          <SummaryRow label={t('admin.orderDetail.value')} value={`${toman(o.notionalIrr)} ${t('common.toman')}`} />
          <SummaryRow label={t('trade.fee')} value={`${toman(o.feeIrr)} ${t('common.toman')}`} />
          <SummaryRow label={o.side === 'SELL' ? t('admin.orderDetail.netCredit') : t('trade.payTotal')} value={`${toman(o.totalIrr)} ${t('common.toman')}`} />
          <SummaryRow label={t('admin.orderDetail.quoteId')} value={<span className="sg-ltr">{d.quote.humanCode}</span>} />
          <SummaryRow label={t('admin.orders.approver')} value={approver(o)} />
          {o.rejectReasonCode ? <SummaryRow label={t('trade.reason')} value={tDynamic(`orderReject.${o.rejectReasonCode}`)} /> : null}
          {d.rejectNote ? <SummaryRow label={t('admin.orderDetail.internalNote')} value={d.rejectNote} /> : null}
          <SummaryRow
            label={t('admin.orderDetail.supervisory')}
            value={d.supervisoryEnabled ? t('admin.orderDetail.supervisoryOn') : t('admin.orderDetail.supervisoryOff')}
          />
        </div>
        <div className="admin__panel admin__stack">
          <h2 className="sg-t-title">{t('admin.orderDetail.timeline')}</h2>
          <ol className="admin__list">
            {d.timeline.map((e, i) => (
              <li key={i} className="sg-t-body">
                {tDynamic(`orderEvent.${e.kind}`)}
                {e.actorName ? ` · ${e.actorName}` : ''}
                <span className="sg-t-caption admin__muted"> {formatTehranJalali(new Date(e.createdAt), 'HH:mm:ss')}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <h2 className="sg-t-title">{t('admin.orderDetail.journal')}</h2>
      <p className="sg-t-caption admin__muted">{t('admin.orderDetail.ledgerNote')}</p>
      {d.journals.length === 0 ? <p className="sg-t-body admin__muted">{t('admin.orderDetail.noJournal')}</p> : null}
      {d.journals.map((j) => (
        <div key={j.id} className="admin__table-wrap">
          <p className="sg-t-body-strong">
            <span className="sg-ltr">{toPersianDigits(j.humanNumber)}</span> · {j.type} · {when(j.createdAt)}
          </p>
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.orderDetail.account')}</th>
                <th>{t('admin.orderDetail.debit')}</th>
                <th>{t('admin.orderDetail.credit')}</th>
                <th>{t('admin.orderDetail.unit')}</th>
              </tr>
            </thead>
            <tbody>
              {j.lines.map((l, i) => (
                <tr key={i}>
                  <td>{accountName(l)}{l.ownerType === 'customer' && o.customerName ? ` · ${o.customerName}` : ''}</td>
                  <td>{l.side === 'debit' ? amountText(l.amount) : '—'}</td>
                  <td>{l.side === 'credit' ? amountText(l.amount) : '—'}</td>
                  <td>{tDynamic(`ledgerUnit.${l.unit}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="sg-t-caption admin__muted">{t('admin.orderDetail.reversalNote')}</p>
    </AdminPage>
  );
}
