import { ORDER_REJECT_REASONS, type DeskOrderView, type DeskQueue, type OrderRejectReasonCode } from '@sharghi/contracts';
import {
  fillMessage,
  formatFeePercent,
  formatGramsFromMg,
  formatPpmPercent,
  formatSignedPercent,
  formatTehranJalali,
  formatToman,
  t,
  tDynamic,
  toPersianDigits,
  type MessageKey,
} from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, Flash, initials, LoadError, mmss, StatusDot, TableSkeleton, toman, useFlash, useServerNow, type StatusDotTone } from './common.js';
import { ago, StripItem } from './dashboard.js';
import { orderQty, SideChip } from './orders.js';

const KEY = ['staff-desk'] as const;
/** Where the tolerance marker sits on the price-move bar (AdminDesk: `right: 68.75%`). */
const MARK_BP = 6875n;

interface Me {
  staff: { id: string; role: string; permissions: string[] };
}

const grams = (mg: string | bigint): string => `${formatGramsFromMg(BigInt(mg))} ${t('unit.grams')}`;
const tomanText = (irr: string): string => `${toman(irr)} ${t('common.toman')}`;
const clock = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
const isDone = (o: DeskOrderView): boolean => o.state === 'COMPLETED' || o.state === 'REJECTED' || o.state === 'EXPIRED' || o.state === 'FAILED';

/** Whole months since `since` (at least one), for "۱۴ معامله در ۶ ماه". */
export function monthsSince(since: string, nowMs: number): number {
  return Math.max(1, Math.floor((nowMs - Date.parse(since)) / (30.4375 * 86_400_000)));
}

/** The review window as the board writes it: "۲ دقیقه" (or seconds when not whole minutes). */
function windowText(seconds: number): string {
  return seconds % 60 === 0
    ? fillMessage(t('admin.desk.minutes'), { n: toPersianDigits(seconds / 60) })
    : fillMessage(t('admin.desk.seconds'), { n: toPersianDigits(seconds) });
}

/**
 * The price-move bar: the market's signed move since the lock (customer buy: up is against the company,
 * sell: down is), how far the fill reaches against a tolerance marker at 68.75%, and its colour.
 */
export function priceMove(o: Pick<DeskOrderView, 'side' | 'adverseMovePpm' | 'withinTolerance'>, tolerancePpm: string) {
  if (o.adverseMovePpm === null) return null;
  const adverse = BigInt(o.adverseMovePpm);
  const tol = BigInt(tolerancePpm);
  const market = o.side === 'BUY' ? adverse : -adverse;
  const reach = adverse <= 0n ? 0n : tol > 0n ? (adverse * MARK_BP) / tol : 10_000n;
  const widthBp = reach > 10_000n ? 10_000n : reach;
  const tone = o.withinTolerance === false ? 'danger' : adverse > 0n && adverse * 2n >= tol ? 'warning' : 'ok';
  return { text: formatSignedPercent(market / 100n), width: `${(widthBp / 100n).toString()}.${(widthBp % 100n).toString().padStart(2, '0')}%`, tone } as const;
}

function resultOf(o: DeskOrderView): { tone: StatusDotTone; label: string } {
  if (o.state === 'COMPLETED') return { tone: 'success', label: o.autoApproved ? t('admin.desk.autoApproved') : t('admin.desk.resultApproved') };
  if (o.state === 'REJECTED') {
    const reason = o.rejectReasonCode ? tDynamic(`orderReject.short.${o.rejectReasonCode}`) : '—';
    return { tone: 'danger', label: fillMessage(t('admin.desk.resultRejected'), { reason }) };
  }
  if (o.state === 'EXPIRED') return { tone: 'neutral', label: t('admin.desk.resultExpired') };
  return { tone: 'danger', label: t('admin.order.FAILED') };
}

/** Seconds from the order to the decision ("۴۱ ث"); "—" when the system approved it at once. */
function decisionTime(o: DeskOrderView): string {
  if (o.autoApproved) return '—';
  const at = o.decidedAt ?? (o.state === 'EXPIRED' ? o.reviewDeadline : null);
  if (!at) return '—';
  const s = Math.max(0, Math.round((Date.parse(at) - Date.parse(o.createdAt)) / 1000));
  return fillMessage(t('admin.desk.secondsShort'), { n: toPersianDigits(s) });
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** AdminDesk / AdminDeskReject, drawn as the boards: queue by deadline, claim, approve, reject with one of five reasons. */
export function DeskPage() {
  const desk = useStaffQuery<{ desk: DeskQueue }>([...KEY], '/v1/staff/desk', { refetchIntervalMs: 5_000 });
  useStaffStream({ desk: [[...KEY]], price: [[...KEY]] });
  const me = useStaffQuery<Me>(['staff-me'], '/v1/staff/auth/me');
  const [selected, setSelected] = useState<string | null>(null);
  const flash = useFlash();
  const serverNow = useServerNow(desk.data?.desk.now ?? new Date(0).toISOString(), desk.dataUpdatedAt);

  if (desk.isPending || desk.isError || !desk.data?.desk) {
    return (
      <>
        <AdmPageHead title={t('admin.desk')} subtitle={t('admin.desk.subtitle')} />
        {desk.isPending ? <TableSkeleton /> : <LoadError error={desk.error} />}
      </>
    );
  }
  const d = desk.data.desk;
  const current = d.orders.find((o) => o.id === selected) ?? d.recent.find((o) => o.id === selected) ?? d.orders[0] ?? null;
  const secondsLeft = (o: DeskOrderView): number => Math.max(0, Math.ceil((Date.parse(o.reviewDeadline) - serverNow) / 1000));

  return (
    <>
      <AdmPageHead title={t('admin.desk')} subtitle={t('admin.desk.subtitle')}>
        <AutoApprovalChip d={d} />
        <Link to="/settings" className="adm-btn adm-btn--secondary">
          <I.SettingsIcon size={18} />
          <span>{t('admin.desk.rules')}</span>
        </Link>
      </AdmPageHead>
      {d.strip.exposureBreached ? <Alert tone="danger" title={t('admin.desk.exposureBreached')} /> : null}
      <DeskStrip d={d} serverNow={serverNow} />
      <div className="adm-desk">
        <div className="adm-desk__main">
          <section className="adm-card adm-card--sunken" aria-labelledby="q-t">
            <div className="adm-card__head adm-card__head--table">
              <div className="adm-card__titles">
                <h2 id="q-t" className="adm-card__title">
                  {t('admin.desk.queue')}
                </h2>
                <p className="adm-caption">
                  {t('admin.desk.queueHint')} · {fillMessage(t('admin.desk.queueWindow'), { window: windowText(d.strip.reviewWindowSeconds) })}
                </p>
              </div>
              <span className="adm-desk__count">{fillMessage(t('admin.desk.openCount'), { n: toPersianDigits(d.orders.length) })}</span>
            </div>
            <div className="adm-dq">
              {d.orders.length === 0 ? <p className="adm-empty">{t('admin.desk.emptyQueue')}</p> : null}
              {d.orders.map((o) => (
                <QueueItem
                  key={o.id}
                  o={o}
                  on={current?.id === o.id}
                  mine={o.claimedBy !== null && o.claimedBy === me.data?.staff.id}
                  secs={secondsLeft(o)}
                  windowSeconds={d.strip.reviewWindowSeconds}
                  onSelect={() => setSelected(o.id)}
                />
              ))}
            </div>
          </section>
          <RecentCard rows={d.recent} />
        </div>
        <div className="adm-desk__side">
          {current ? (
            <DetailPanel
              key={current.id}
              o={current}
              d={d}
              me={me.data?.staff}
              secs={secondsLeft(current)}
              serverNow={serverNow}
              onFlash={flash.show}
            />
          ) : null}
        </div>
      </div>
      <Flash message={flash.message} />
    </>
  );
}

/** "تأیید خودکار تا ۵ گرم و ۱ سکه" with the board's switch; read-only here (UI-27): on unless exposure stopped it. */
function AutoApprovalChip({ d }: { d: DeskQueue }) {
  const label = fillMessage(t('admin.desk.autoChip'), {
    grams: formatGramsFromMg(BigInt(d.strip.autoApprovalCapMg)).replace(/٫۰+$/, ''),
    coins: toPersianDigits(d.strip.autoApprovalCapCoins),
  });
  return (
    <span className="adm-autochip" title={t('admin.desk.autoSwitchHint')}>
      <span className="adm-autochip__label">{label}</span>
      <label className="adm-switch">
        <input type="checkbox" role="switch" className="adm-switch__input" aria-label={t('admin.desk.autoSwitch')} checked={!d.strip.exposureBreached} readOnly disabled />
        <span className="adm-switch__track" aria-hidden="true">
          <span className="adm-switch__knob" />
        </span>
      </label>
    </span>
  );
}

function DeskStrip({ d, serverNow }: { d: DeskQueue; serverNow: number }) {
  const gold = d.strip.capacity.find((c) => c.instrument === 'GOLD_750');
  const coin = d.strip.capacity.find((c) => c.instrument === 'EMAMI_COIN');
  const mid = d.strip.goldMid;
  const open = d.strip.goldOpen;
  const band =
    open.band === null
      ? t('admin.dashboardPage.noTarget')
      : `${open.inBand ? t('admin.dashboardPage.inBand') : t('admin.dashboardPage.outOfBand')} ±${grams(open.band)}`;
  return (
    <div className="adm-strip adm-strip--5" role="group" aria-label={t('admin.desk')}>
      <StripItem
        label={t('admin.desk.goldMid')}
        value={mid ? formatToman(BigInt(mid.midToman)) : '—'}
        hint={
          mid ? (
            <>
              <span className="adm-strip__live" aria-hidden="true" />
              {tDynamic(`admin.pricing.source.${mid.source}`)} · {ago(mid.publishedAt, new Date(serverNow).toISOString())}
            </>
          ) : undefined
        }
      />
      <StripItem
        label={t('admin.dashboardPage.goldOpen')}
        value={open.open === null ? '—' : `${BigInt(open.open) > 0n ? '+' : ''}${grams(open.open)}`}
        hint={band}
        tone={open.inBand === false ? 'gold' : undefined}
      />
      <StripItem
        label={t('admin.desk.capacityGold')}
        value={gold ? grams(gold.capacity) : '—'}
        hint={fillMessage(t('admin.desk.coinCapacity'), { n: coin ? toPersianDigits(coin.capacity) : '—' })}
      />
      <StripItem label={t('admin.desk.freeLiquidity')} value={tomanText(d.strip.freeLiquidityIrr)} hint={t('admin.desk.forBuyback')} />
      <StripItem label={t('admin.desk.tolerance')} value={formatPpmPercent(d.strip.priceTolerancePpm)} hint={t('admin.desk.toleranceHint')} />
    </div>
  );
}

/** The server's rule for a customer's sale: what paying it leaves of the company's free cash. */
function cashAfter(o: DeskOrderView, strip: DeskQueue['strip']): 'ABOVE_FLOOR' | 'BELOW_FLOOR' | 'SHORT' {
  const cost = BigInt(o.totalIrr) - BigInt(strip.customerFundsExcessIrr);
  if (cost <= 0n) return 'ABOVE_FLOOR';
  const left = BigInt(strip.freeLiquidityIrr) - cost;
  if (left < 0n) return 'SHORT';
  return left < BigInt(strip.liquidityFloorIrr) ? 'BELOW_FLOOR' : 'ABOVE_FLOOR';
}

function flagChip(o: DeskOrderView): { label: string; danger: boolean } | null {
  const f = o.riskFlags;
  if (o.withinTolerance === false) {
    return { label: [f['OVER_AUTO_CAP'] === true ? t('admin.desk.largeOrder') : null, t('admin.desk.priceMove')].filter(Boolean).join(' · '), danger: true };
  }
  const parts = [
    f['OVER_AUTO_CAP'] === true ? t('admin.desk.overCap') : null,
    f['OVER_SESSION_CAP'] === true ? t('admin.desk.sessionCap') : null,
    f['CUSTOMER_WATCH'] === true ? t('admin.desk.customerWatch') : null,
  ].filter(Boolean);
  return parts.length ? { label: parts.join(' · '), danger: false } : null;
}

function QueueItem({
  o,
  on,
  mine,
  secs,
  windowSeconds,
  onSelect,
}: {
  o: DeskOrderView;
  on: boolean;
  mine: boolean;
  secs: number;
  windowSeconds: number;
  onSelect: () => void;
}) {
  const timed = o.state === 'PENDING_REVIEW' || o.state === 'CLAIMED';
  const urgent = timed && secs <= 30;
  const share = timed && windowSeconds > 0 ? Math.min(100, (secs / windowSeconds) * 100) : 0;
  const flag = flagChip(o);
  return (
    <button type="button" className="adm-dq__item" data-on={on ? '1' : '0'} aria-pressed={on} onClick={onSelect}>
      <span className="adm-dq__time">
        <span className={`adm-dq__secs${urgent ? ' adm-dq__secs--urgent' : ''}`}>{timed ? mmss(secs) : '—'}</span>
        <span className="adm-dq__bar">
          <span className={`adm-dq__fill${urgent ? ' adm-dq__fill--urgent' : ''}`} style={{ width: `${share.toFixed(1)}%` }} />
        </span>
      </span>
      <span className="adm-dq__who">
        <span className="adm-dq__line">
          <SideChip side={o.side} />
          <span className="adm-dq__asset">{t(`instrument.${o.instrument}` as const)}</span>
          <span className="adm-dq__code">
            #<bdi>{o.humanCode}</bdi>
          </span>
        </span>
        <span className="adm-dq__line adm-dq__line--sub">
          <span className="adm-dq__name">{o.customerName ?? o.customerId.slice(-8)}</span>
          <span className="adm-dq__tier">{`· ${t(`level.${o.kycLevel}` as const)}`}</span>
        </span>
      </span>
      <span className="adm-dq__amount">
        <span className="adm-dq__qty">{orderQty(o)}</span>
        <span className="adm-dq__total adm-o1">{tomanText(o.totalIrr)}</span>
      </span>
      <span className="adm-dq__state">
        {o.state === 'PENDING_REVIEW' ? <span className="adm-dq__free">{t('admin.desk.free')}</span> : null}
        {o.state === 'CLAIMED' && mine ? <span className="adm-dq__mine">{t('admin.desk.mine')}</span> : null}
        {o.state === 'CLAIMED' && !mine ? (
          <span className="adm-dq__other">
            <I.LockIcon size={14} />
            {o.claimedByName ?? '—'}
          </span>
        ) : null}
        {o.state === 'MANUAL_REVIEW' ? <span className="adm-dq__free">{t('admin.desk.manualReview')}</span> : null}
        {o.state === 'APPROVING' ? <span className="adm-dq__free">{t('trade.finalizing')}</span> : null}
        {/* always present, as on the board: the column's gap keeps every card the same height */}
        <span className="adm-o2 adm-dq__flag">{flag ? <span className={`adm-flag${flag.danger ? ' adm-flag--danger' : ''}`}>{flag.label}</span> : null}</span>
      </span>
    </button>
  );
}

function RecentCard({ rows }: { rows: DeskOrderView[] }) {
  return (
    <AdmCard
      titleId="rd-t"
      title={t('admin.desk.recent')}
      flushTable
      actions={
        <Link to="/orders" className="adm-btn adm-btn--ghost adm-btn--sm">
          <span>{t('admin.desk.allOrders')}</span>
        </Link>
      }
    >
      <div className="adm-hscroll">
        <table className="adm-tbl" aria-label={t('admin.desk.recentTable')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.desk.number')}</th>
              <th scope="col">{t('admin.desk.type')}</th>
              <th scope="col" className="adm-o2">
                {t('admin.desk.asset')}
              </th>
              <th scope="col" className="adm-tbl__end">
                {t('admin.desk.quantity')}
              </th>
              <th scope="col">{t('admin.desk.result')}</th>
              <th scope="col" className="adm-o1">
                {t('admin.desk.decider')}
              </th>
              <th scope="col" className="adm-tbl__end adm-o1">
                {t('admin.desk.decisionTime')}
              </th>
              <th scope="col" className="adm-tbl__end">
                {t('admin.desk.clock')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
              const r = resultOf(o);
              return (
                <tr key={o.id}>
                  <td>
                    <Link to="/orders/$id" params={{ id: o.id }} className="adm-tbl__link">
                      <bdi>{o.humanCode}</bdi>
                    </Link>
                  </td>
                  <td>
                    <SideChip side={o.side} />
                  </td>
                  <td className="adm-o2">{t(`instrument.short.${o.instrument}` as const)}</td>
                  <td className="adm-tbl__end">{orderQty(o)}</td>
                  <td>
                    <StatusDot tone={r.tone}>{r.label}</StatusDot>
                  </td>
                  <td className="adm-o1">{o.decidedByName ?? t('admin.desk.system')}</td>
                  <td className="adm-tbl__end adm-o1">{decisionTime(o)}</td>
                  <td className="adm-tbl__end">{clock(o.decidedAt ?? o.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="adm-empty">{t('common.empty')}</p> : null}
      </div>
    </AdmCard>
  );
}

function DetailPanel({
  o,
  d,
  me,
  secs,
  serverNow,
  onFlash,
}: {
  o: DeskOrderView;
  d: DeskQueue;
  me: Me['staff'] | undefined;
  secs: number;
  serverNow: number;
  onFlash: (m: string) => void;
}) {
  const action = useStaffAction([...KEY]);
  const [rejecting, setRejecting] = useState(false);
  const done = isDone(o);
  const timed = o.state === 'PENDING_REVIEW' || o.state === 'CLAIMED';
  const mine = o.claimedBy !== null && o.claimedBy === me?.id;
  const gm = me?.role === 'GENERAL_MANAGER';
  const canDecide = o.state === 'MANUAL_REVIEW' || (o.state === 'CLAIMED' && (mine || gm));
  const byOther = o.state === 'CLAIMED' && !mine;
  const breach = o.withinTolerance === false;
  const move = priceMove(o, d.strip.priceTolerancePpm);
  const tol = formatPpmPercent(d.strip.priceTolerancePpm);
  const no = o.humanCode;

  const cash = o.side === 'SELL' ? cashAfter(o, d.strip) : 'ABOVE_FLOOR';

  const cap = (() => {
    if (o.side === 'BUY') {
      const c = d.strip.capacity.find((x) => x.instrument === o.instrument);
      if (!c) return { ok: true, text: `${t('admin.desk.capSell')}: —` };
      const qty = o.instrument === 'GOLD_750' ? grams(c.capacity) : `${toPersianDigits(c.capacity)} ${t('unit.coins')}`;
      const ok = BigInt(c.capacity) >= 0n;
      return { ok, text: `${t('admin.desk.capSell')}: ${qty} · ${ok ? t('admin.desk.enough') : t('admin.desk.notEnough')}` };
    }
    const word = cash === 'SHORT' ? t('admin.desk.notEnough') : cash === 'BELOW_FLOOR' ? t('admin.desk.belowFloor') : t('admin.desk.enough');
    return { ok: cash === 'ABOVE_FLOOR', text: `${t('admin.desk.capLiquidity')}: ${tomanText(d.strip.freeLiquidityIrr)} · ${word}` };
  })();
  const blocked = cash === 'SHORT' || (cash === 'BELOW_FLOOR' && !me?.permissions.includes('approve_below_cash_floor'));

  async function approve() {
    if (await action.run(`/v1/staff/desk/${o.id}/approve`)) onFlash(fillMessage(t('admin.desk.approvedToast'), { no }));
  }

  return (
    <section className="adm-dp" aria-label={t('admin.desk.detail')}>
      <div className="adm-dp__top">
        <div className="adm-dp__title">
          <span className="adm-dp__asset">
            <SideChip side={o.side} />
            <h2 className="adm-dp__h">{t(`instrument.${o.instrument}` as const)}</h2>
          </span>
          <span className="adm-caption adm-num">{fillMessage(t('admin.desk.orderNo'), { no })}</span>
          <span className="adm-caption adm-num">{fillMessage(t('admin.desk.lockedPrice'), { price: formatToman(BigInt(o.priceToman)) })}</span>
        </div>
        <div className="adm-dp__deadline">
          <span className="adm-caption">{t('admin.desk.deadline')}</span>
          <span className={`adm-dp__secs${timed && secs <= 30 ? ' adm-dp__secs--urgent' : ''}`}>{timed ? mmss(secs) : '—'}</span>
        </div>
      </div>

      <Link to="/customers/$id" params={{ id: o.customerId }} className="adm-dp__cust">
        <span className="adm-dp__avatar" aria-hidden="true">
          {initials(o.customerName)}
        </span>
        <span className="adm-dp__who">
          <span className="adm-dp__name">{o.customerName ?? o.customerId.slice(-8)}</span>
          <span className="adm-caption">
            {`${t(`level.${o.kycLevel}` as const)} · ${fillMessage(t('admin.desk.history'), {
              trades: toPersianDigits(o.customerTrades),
              months: toPersianDigits(monthsSince(o.customerSince, serverNow)),
            })}`}
          </span>
        </span>
        <I.ChevronIcon size={16} />
      </Link>

      <dl className="adm-glance">
        <div className="adm-glance__row">
          <dt>{t('admin.desk.quantity')}</dt>
          <dd>{orderQty(o)}</dd>
        </div>
        <div className="adm-glance__row">
          <dt>{t('admin.desk.valueLocked')}</dt>
          <dd>{tomanText(o.notionalIrr)}</dd>
        </div>
        <div className="adm-glance__row">
          <dt>{fillMessage(t('admin.desk.fee'), { fee: formatFeePercent(o.feePpm) })}</dt>
          <dd>{tomanText(o.feeIrr)}</dd>
        </div>
        <div className="adm-glance__row">
          <dt>{o.side === 'BUY' ? t('admin.desk.totalBuy') : t('admin.desk.totalSell')}</dt>
          <dd>
            <span className="adm-dp__total">{tomanText(o.totalIrr)}</span>
          </dd>
        </div>
      </dl>

      <span className="adm-dp__checks-title">{t('admin.desk.checks')}</span>
      <div className="adm-dp__checks">
        <div className="adm-dp__move">
          <div className="adm-dp__move-row">
            <span>{t('admin.desk.moveSinceLock')}</span>
            <span dir="ltr" className="adm-dp__move-value">
              {move ? move.text : '—'}
            </span>
          </div>
          <span className="adm-dp__bar">
            {move ? <span className={`adm-dp__fill adm-dp__fill--${move.tone}`} style={{ width: move.width }} /> : null}
            <span className="adm-dp__mark" title={t('admin.desk.toleranceMark')} />
          </span>
          <span className="adm-caption">{fillMessage(breach ? t('admin.desk.beyondTolerance') : t('admin.desk.inTolerance'), { tol })}</span>
        </div>
        <div className={`adm-dp__check${cap.ok ? '' : ' adm-dp__check--warn'}`}>
          {cap.ok ? <I.CheckCircleIcon /> : <I.WarningIcon />}
          <span>{cap.text}</span>
        </div>
        <div className="adm-dp__check">
          <I.CheckCircleIcon />
          <span>{t('admin.desk.limitsOk')}</span>
        </div>
        <div className="adm-dp__check adm-dp__check--info">
          <I.InfoIcon />
          <span>
            {fillMessage(t('admin.desk.supervisory'), { state: d.strip.supervisoryEnabled ? t('admin.desk.supervisoryOn') : t('admin.desk.supervisoryOff') })}
          </span>
        </div>
      </div>

      {breach && !done ? (
        <div role="alert" className="adm-dp__note adm-dp__note--danger">
          <I.AlertCircleIcon />
          <span>{t('admin.desk.outOfToleranceNote')}</span>
        </div>
      ) : null}
      {cash !== 'ABOVE_FLOOR' && !done ? (
        <div role="alert" className="adm-dp__note adm-dp__note--danger">
          <I.AlertCircleIcon />
          <span>{cash === 'SHORT' ? t('admin.desk.shortNote') : fillMessage(t('admin.desk.belowFloorNote'), { floor: tomanText(d.strip.liquidityFloorIrr) })}</span>
        </div>
      ) : null}

      {o.state === 'PENDING_REVIEW' ? (
        <div className="adm-dp__claim">
          <button
            type="button"
            className="adm-btn adm-btn--primary adm-btn--lg adm-btn--block"
            disabled={action.busy}
            onClick={() => void action.run(`/v1/staff/desk/${o.id}/claim`)}
          >
            <I.LockIcon />
            <span>{t('admin.desk.claim')}</span>
          </button>
          <p className="adm-caption">{t('admin.desk.claimNote')}</p>
        </div>
      ) : null}

      {canDecide ? (
        <div className="adm-dp__decide">
          <button type="button" className="adm-btn adm-btn--danger-soft adm-btn--lg adm-btn--block" disabled={action.busy} onClick={() => setRejecting(true)}>
            <I.CloseIcon />
            <span>{t('admin.desk.reject')}</span>
          </button>
          <button type="button" className="adm-btn adm-btn--primary adm-btn--lg adm-btn--block" disabled={action.busy || blocked} onClick={() => void approve()}>
            {breach || cash === 'BELOW_FLOOR' ? <I.StaffIcon size={18} /> : <I.CheckIcon />}
            <span>{breach ? t('admin.desk.approveOutOfTolerance') : cash === 'BELOW_FLOOR' ? t('admin.desk.approveBelowFloor') : t('admin.desk.approve')}</span>
          </button>
        </div>
      ) : null}

      {o.state === 'CLAIMED' && (mine || gm) ? (
        <button type="button" className="adm-dp__release" disabled={action.busy} onClick={() => void action.run(`/v1/staff/desk/${o.id}/release`)}>
          {t('admin.desk.release')}
        </button>
      ) : null}

      {byOther ? (
        <div className="adm-dp__note">
          <I.LockIcon />
          <span>{fillMessage(t('admin.desk.byOther'), { name: o.claimedByName ?? '—' })}</span>
        </div>
      ) : null}

      {o.state === 'COMPLETED' ? (
        <div role="status" className="adm-dp__note adm-dp__note--success">
          <I.CheckCircleIcon />
          <span>{t('admin.desk.approvedNote')}</span>
        </div>
      ) : null}
      {o.state === 'REJECTED' ? (
        <div role="status" className="adm-dp__note adm-dp__note--danger">
          <I.XCircleIcon />
          <span>{t('admin.desk.rejectedNote')}</span>
        </div>
      ) : null}
      {o.state === 'EXPIRED' ? (
        <div role="status" className="adm-dp__note">
          <I.MarketIcon size={18} />
          <span>{t('admin.desk.expiredNote')}</span>
        </div>
      ) : null}

      {action.error && !rejecting ? <Alert tone="danger" title={action.error} /> : null}
      {rejecting ? (
        <RejectDialog
          o={o}
          busy={action.busy}
          error={action.error}
          onClose={() => setRejecting(false)}
          onSubmit={async (reason, note) => {
            const res = await action.run(`/v1/staff/desk/${o.id}/reject`, note ? { reason, note } : { reason });
            if (res) {
              setRejecting(false);
              onFlash(fillMessage(t('admin.desk.rejectedToast'), { reason: tDynamic(`orderReject.${reason}`) }));
            }
          }}
        />
      ) : null}
    </section>
  );
}

/** AdminDeskReject: one of five reasons, an internal note, and what the customer will see. */
function RejectDialog({
  o,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  o: DeskOrderView;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (reason: OrderRejectReasonCode, note: string | null) => Promise<void>;
}) {
  const [reason, setReason] = useState<OrderRejectReasonCode>('PRICE_MOVE');
  const [note, setNote] = useState('');
  return (
    <Dialog
      isOpen
      onOpenChange={(open) => (open ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={fillMessage(t('admin.desk.rejectTitle'), { no: o.humanCode })}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--danger" disabled={busy} onClick={() => void onSubmit(reason, note.trim() || null)}>
            {t('admin.desk.rejectSubmit')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.desk.rejectHint')}</p>
        <div role="radiogroup" aria-label={t('admin.desk.reason')} className="adm-reasons">
          {ORDER_REJECT_REASONS.map((code) => (
            <label key={code} className="adm-reason">
              <input type="radio" name={`reason-${o.id}`} value={code} checked={reason === code} onChange={() => setReason(code)} />
              <span>{tDynamic(`orderReject.${code}` as MessageKey)}</span>
            </label>
          ))}
        </div>
        <div className="adm-field">
          <label htmlFor={`note-${o.id}`} className="adm-field__label">
            {t('admin.desk.internalNote')}
          </label>
          <textarea
            id={`note-${o.id}`}
            className="adm-textarea"
            rows={2}
            maxLength={1000}
            placeholder={t('admin.desk.notePlaceholder')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="adm-dlg__info">
          <I.InfoIcon size={16} />
          <span>{t('admin.desk.customerSees')}</span>
        </div>
        {error ? <Alert tone="danger" title={error} /> : null}
      </div>
    </Dialog>
  );
}
