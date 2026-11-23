import { ORDER_REJECT_REASONS, type DeskOrderView, type DeskQueue, type OrderRejectReasonCode } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, TextField, type StatusTone } from '@sharghi/ui';
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, toman, when } from './common.js';

interface Me {
  staff: { id: string; role: string; permissions: string[] };
}

const qty = (o: Pick<DeskOrderView, 'instrument' | 'quantity'>): string =>
  o.instrument === 'GOLD_750' ? `${formatGramsFromMg(BigInt(o.quantity))} ${t('unit.grams')}` : `${toPersianDigits(o.quantity)} ${t('unit.coins')}`;

const sideLabel = (o: DeskOrderView): string => (o.side === 'BUY' ? t('admin.market.customerBuy') : t('admin.market.customerSell'));

function useSecondTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function resultBadge(o: DeskOrderView): { tone: StatusTone; label: string } {
  if (o.state === 'COMPLETED') return { tone: 'success', label: o.autoApproved ? t('admin.desk.autoApproved') : t('admin.order.COMPLETED') };
  if (o.state === 'REJECTED') {
    return { tone: 'danger', label: `${t('admin.order.REJECTED')}${o.rejectReasonCode ? ` · ${tDynamic(`orderReject.${o.rejectReasonCode}`)}` : ''}` };
  }
  if (o.state === 'EXPIRED') return { tone: 'neutral', label: t('admin.order.EXPIRED') };
  return { tone: 'danger', label: t('admin.order.FAILED') };
}

function RejectDialog({ o, run, busy, error }: { o: DeskOrderView; run: (path: string, body?: unknown) => Promise<unknown>; busy: boolean; error: string | null }) {
  const [reason, setReason] = useState<OrderRejectReasonCode>('PRICE_MOVE');
  const [note, setNote] = useState('');
  return (
    <ConfirmAction
      label={t('admin.desk.reject')}
      title={`${t('admin.desk.reject')} ${o.humanCode}`}
      description={`${sideLabel(o)} · ${qty(o)} · ${toman(o.totalIrr)} ${t('common.toman')}`}
      variant="danger-soft"
      busy={busy}
      extra={
        <div className="admin__stack">
          <p className="sg-t-caption admin__muted">{t('admin.desk.rejectHint')}</p>
          <fieldset className="admin__stack admin__fieldset">
            <legend className="sg-t-body-strong">{t('trade.reason')}</legend>
            {ORDER_REJECT_REASONS.map((code) => (
              <label key={code} className="sg-t-body">
                <input type="radio" name={`reason-${o.id}`} value={code} checked={reason === code} onChange={() => setReason(code)} /> {tDynamic(`orderReject.${code}`)}
              </label>
            ))}
          </fieldset>
          <TextField label={t('admin.desk.internalNote')} value={note} onChange={setNote} />
          <p className="sg-t-caption admin__muted">{t('admin.desk.customerSees')}</p>
          {error ? <Alert tone="danger" title={error} /> : null}
        </div>
      }
      onConfirm={async () => (await run(`/v1/staff/desk/${o.id}/reject`, note.trim() ? { reason, note: note.trim() } : { reason })) !== null}
    />
  );
}

function RowActions({ o, me }: { o: DeskOrderView; me: Me['staff'] | undefined }) {
  const action = useStaffAction(['staff-desk']);
  const [toStaffId, setToStaffId] = useState('');
  const mine = o.claimedBy !== null && o.claimedBy === me?.id;
  const gm = me?.role === 'GENERAL_MANAGER';
  const canDecide = o.state === 'MANUAL_REVIEW' || (o.state === 'CLAIMED' && (mine || gm));
  const outOfTolerance = o.withinTolerance === false;
  const target = `${sideLabel(o)} · ${qty(o)} · ${toman(o.totalIrr)} ${t('common.toman')}`;
  const error = action.error ? <Alert tone="danger" title={action.error} /> : null;
  return (
    <div className="admin__actions">
      {o.state === 'PENDING_REVIEW' ? (
        <Button size="sm" variant="primary" loading={action.busy} isDisabled={action.busy} onPress={() => void action.run(`/v1/staff/desk/${o.id}/claim`)}>
          {t('admin.desk.claim')}
        </Button>
      ) : null}
      {canDecide ? (
        <ConfirmAction
          label={outOfTolerance ? t('admin.desk.approveOutOfTolerance') : t('admin.desk.approve')}
          title={`${t('admin.desk.approve')} ${o.humanCode}`}
          description={target}
          variant={outOfTolerance ? 'danger' : 'primary'}
          busy={action.busy}
          extra={<>{outOfTolerance ? <Alert tone="warning" title={t('admin.desk.outOfToleranceNote')} /> : null}{error}</>}
          onConfirm={async () => (await action.run(`/v1/staff/desk/${o.id}/approve`)) !== null}
        />
      ) : null}
      {canDecide ? <RejectDialog o={o} run={action.run} busy={action.busy} error={action.error} /> : null}
      {o.state === 'CLAIMED' && (mine || gm) ? (
        <>
          <Button size="sm" variant="secondary" isDisabled={action.busy} onPress={() => void action.run(`/v1/staff/desk/${o.id}/release`)}>
            {t('admin.desk.release')}
          </Button>
          <ConfirmAction
            label={t('admin.desk.handover')}
            title={t('admin.desk.handover')}
            description={target}
            variant="secondary"
            busy={action.busy}
            extra={<><TextField label={t('admin.desk.handoverTo')} value={toStaffId} onChange={setToStaffId} inputDir="ltr" />{error}</>}
            onConfirm={async () => toStaffId.trim() !== '' && (await action.run(`/v1/staff/desk/${o.id}/handover`, { toStaffId: toStaffId.trim() })) !== null}
          />
        </>
      ) : null}
      {!canDecide && o.state !== 'PENDING_REVIEW' ? error : null}
      {o.state === 'PENDING_REVIEW' ? error : null}
    </div>
  );
}

function Strip({ desk }: { desk: DeskQueue }) {
  const gold = desk.strip.capacity.find((c) => c.instrument === 'GOLD_750');
  const coin = desk.strip.capacity.find((c) => c.instrument === 'EMAMI_COIN');
  return (
    <div className="admin__grid">
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.desk.capacityGold')}</span>
        <span className="sg-t-title">{gold ? `${formatGramsFromMg(BigInt(gold.capacity))} ${t('unit.grams')}` : '—'}</span>
        <span className="sg-t-caption">{t('wallet.coin')}: {coin ? `${toPersianDigits(coin.capacity)} ${t('unit.coins')}` : '—'}</span>
      </div>
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.desk.freeLiquidity')}</span>
        <span className="sg-t-title">{toman(desk.strip.freeLiquidityIrr)} {t('common.toman')}</span>
        <span className="sg-t-caption">{t('admin.desk.forBuyback')}</span>
      </div>
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.desk.tolerance')}</span>
        <span className="sg-t-title">{formatPpmPercent(desk.strip.priceTolerancePpm)}</span>
        <span className="sg-t-caption">{t('admin.desk.toleranceHint')}</span>
      </div>
    </div>
  );
}

/** AdminDesk / AdminDeskReject: queue by deadline, claim, approve, reject with one of five reasons. */
export function DeskPage() {
  const desk = useStaffQuery<{ desk: DeskQueue }>(['staff-desk'], '/v1/staff/desk', { refetchIntervalMs: 5_000 });
  useStaffStream({ desk: [['staff-desk']], price: [['staff-desk']] });
  const me = useStaffQuery<Me>(['staff-me'], '/v1/staff/auth/me');
  const now = useSecondTick();
  if (desk.isPending) return <AdminPage title={t('admin.desk')}><TableSkeleton /></AdminPage>;
  if (desk.isError) return <AdminPage title={t('admin.desk')}><LoadError /></AdminPage>;
  const d = desk.data.desk;
  const serverNow = Date.parse(d.now) + (now - desk.dataUpdatedAt);
  const secondsLeft = (o: DeskOrderView): number => Math.max(0, Math.ceil((Date.parse(o.reviewDeadline) - serverNow) / 1000));

  return (
    <AdminPage title={t('admin.desk')}>
      <p className="sg-t-body admin__muted">{t('admin.desk.subtitle')}</p>
      {d.strip.exposureBreached ? <Alert tone="danger" title={t('admin.desk.exposureBreached')} /> : null}
      <Strip desk={d} />
      <h2 className="sg-t-title">{t('admin.desk.queue')}</h2>
      <p className="sg-t-caption admin__muted">{t('admin.desk.queueHint')}</p>
      <div className="admin__table-wrap">
        <table className="admin__table">
          <thead>
            <tr>
              <th>{t('admin.desk.number')}</th>
              <th>{t('admin.customer')}</th>
              <th>{t('admin.desk.type')}</th>
              <th>{t('admin.desk.quantity')}</th>
              <th>{t('admin.desk.valueLocked')}</th>
              <th>{t('admin.desk.moveSinceLock')}</th>
              <th>{t('admin.desk.deadline')}</th>
              <th>{t('admin.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {d.orders.map((o) => (
              <tr key={o.id}>
                <td className="sg-ltr"><Link to="/orders/$id" params={{ id: o.id }} aria-label={t('admin.desk.openDetail')}>{o.humanCode}</Link></td>
                <td>{o.customerName ?? o.customerId.slice(-8)} · {t(`level.${o.kycLevel}` as const)}</td>
                <td>{sideLabel(o)}</td>
                <td>{qty(o)}</td>
                <td>{toman(o.totalIrr)}</td>
                <td>
                  {o.adverseMovePpm === null ? '—' : formatPpmPercent(o.adverseMovePpm)}{' '}
                  {o.riskFlags['OVER_AUTO_CAP'] === true ? <Badge tone="info">{t('admin.desk.overCap')}</Badge> : null}{' '}
                  {o.riskFlags['OVER_SESSION_CAP'] === true ? <Badge tone="info">{t('admin.desk.sessionCap')}</Badge> : null}{' '}
                  {o.riskFlags['CUSTOMER_WATCH'] === true ? <Badge tone="warning">{t('admin.desk.customerWatch')}</Badge> : null}{' '}
                  {o.withinTolerance === false ? <Badge tone="danger">{t('admin.desk.priceMove')}</Badge> : null}
                </td>
                <td>{o.state === 'MANUAL_REVIEW' ? '—' : toPersianDigits(secondsLeft(o))}</td>
                <td>
                  {o.state === 'PENDING_REVIEW' ? <Badge tone="gold">{t('admin.desk.free')}</Badge> : null}
                  {o.state === 'CLAIMED' ? (
                    <Badge tone="warning">{o.claimedBy === me.data?.staff.id ? t('admin.desk.mine') : (o.claimedByName ?? '—')}</Badge>
                  ) : null}
                  {o.state === 'MANUAL_REVIEW' ? <Badge tone="info">{t('admin.desk.manualReview')}</Badge> : null}
                  {o.state === 'APPROVING' ? <Badge tone="info">{t('trade.finalizing')}</Badge> : null}
                </td>
                <td><RowActions o={o} me={me.data?.staff} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.orders.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
      </div>
      <p className="sg-t-caption admin__muted">{t('admin.desk.claimNote')}</p>

      <h2 className="sg-t-title">{t('admin.desk.recent')}</h2>
      <div className="admin__table-wrap">
        <table className="admin__table">
          <thead>
            <tr>
              <th>{t('admin.desk.number')}</th>
              <th>{t('admin.desk.type')}</th>
              <th>{t('admin.desk.asset')}</th>
              <th>{t('admin.desk.quantity')}</th>
              <th>{t('admin.desk.result')}</th>
              <th>{t('trade.time')}</th>
            </tr>
          </thead>
          <tbody>
            {d.recent.map((o) => {
              const b = resultBadge(o);
              return (
                <tr key={o.id}>
                  <td className="sg-ltr"><Link to="/orders/$id" params={{ id: o.id }}>{o.humanCode}</Link></td>
                  <td>{sideLabel(o)}</td>
                  <td>{t(`instrument.${o.instrument}` as const)}</td>
                  <td>{qty(o)}</td>
                  <td><Badge tone={b.tone}>{b.label}</Badge></td>
                  <td>{when(o.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="sg-t-caption admin__muted">
        {t('admin.desk.autoApproved')}: {formatGramsFromMg(BigInt(d.strip.autoApprovalCapMg))} {t('unit.grams')} · {toPersianDigits(d.strip.autoApprovalCapCoins)} {t('unit.coins')}
      </p>
    </AdminPage>
  );
}
