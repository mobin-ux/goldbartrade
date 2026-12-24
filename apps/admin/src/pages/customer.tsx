import type { BankInstrumentView, DepositView, KycStatus, Profile, StaffOrderList, StaffShell, StaffWalletAdjustment, Wallet, WithdrawalView } from '@sharghi/contracts';
import { fillMessage, formatGramsFromMg, formatMaskedMobile, formatTehranJalali, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { holdingsEstimateToman } from '@sharghi/money';
import { Alert, Dialog } from '@sharghi/ui';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useCan } from '../two-person.js';
import { AdmCard, Flash, LoadError, StatusDot, TableSkeleton, toman, useFlash } from './common.js';
import { customerStatus, lastSeen } from './customers.js';
import { capText } from './deposits.js';
import { OrderCard, orderQty, orderStatus, SideChip } from './orders.js';
import { AdjustBalanceDialog, AdjustmentsTab } from './wallet-adjustment.js';

type Device = 'android' | 'ios' | 'web' | null;
type Activity =
  | { kind: 'order'; at: string; id: string; humanCode: string; side: 'BUY' | 'SELL'; instrument: 'GOLD_750' | 'EMAMI_COIN'; quantity: string; state: string; autoApproved: boolean }
  | { kind: 'deposit'; at: string; id: string; amountIrr: string; state: string }
  | { kind: 'withdrawal'; at: string; id: string; amountIrr: string; state: string }
  | { kind: 'login'; at: string; id: string; device: Device }
  | { kind: 'kyc'; at: string; id: string; level: 'L1' | 'L2' | 'L3'; state: string };

/** `GET /v1/staff/customers/{id}` (AdminCustomer). */
export interface StaffCustomerDetail {
  profile: Profile;
  wallet: Wallet;
  deposits: DepositView[];
  withdrawals: WithdrawalView[];
  instruments: BankInstrumentView[];
  kyc: KycStatus;
  memberSince: string;
  watched: boolean;
  transactions: Array<{ id: string; kind: 'deposit' | 'withdraw'; amountIrr: string; state: string; createdAt: string }>;
  limitsUsedToday: { buyIrr: string; sellIrr: string; withdrawalIrr: string };
  security: { lastLoginAt: string | null; lastLoginDevice: Device; activeSessions: number; passcodeEnabled: boolean };
  activity: Activity[];
  notes: Array<{ id: string; text: string; authorName: string; createdAt: string }>;
  orderCount: number;
  /** Balance changes made by hand, newest first (P6-65). */
  adjustments: StaffWalletAdjustment[];
}

type Tab = 'orders' | 'tx' | 'dw' | 'adj' | 'delivery' | 'notes';
const TABS: readonly Tab[] = ['orders', 'tx', 'dw', 'adj', 'delivery', 'notes'];
const ORDERS_PER_PAGE = 5;

const sideWord = (side: 'BUY' | 'SELL'): string => (side === 'BUY' ? t('trade.buy') : t('trade.sell'));
const deviceWord = (d: Device): string => (d ? t(`admin.cd.device.${d}`) : '—');
const maskedId = (masked: string | null): string => (masked ? toPersianDigits(masked.replace(/\*/g, '•')) : '—');
const count = (n: number | string | bigint): string => toPersianDigits(BigInt(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));

/** AdminCustomer, drawn as the board: who, actions, five figures, tabs, recent activity, KYC, limits and sign-in. */
export function CustomerDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const key = ['staff-customer', id] as const;
  const detail = useStaffQuery<StaffCustomerDetail>(key, `/v1/staff/customers/${id}`);
  const shell = useStaffQuery<{ shell: StaffShell }>(['staff-shell'], '/v1/staff/dashboard/shell', { refetchIntervalMs: 30_000 });
  const flash = useFlash();
  const canAdjust = useCan('second_approval_money_price');
  const [blocking, setBlocking] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [tab, setTab] = useState<Tab>('orders');

  if (detail.isPending) return <TableSkeleton />;
  if (detail.isError) return <LoadError error={detail.error} />;
  const d = detail.data;
  const p = d.profile;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || formatMaskedMobile(p.mobileMasked);
  const st = customerStatus({ status: p.status, level: p.level, watched: d.watched });
  const w = d.wallet;
  const goldTotal = BigInt(w.goldMg.available) + BigInt(w.goldMg.reserved);
  const coinTotal = BigInt(w.coins.available) + BigInt(w.coins.reserved);
  const prices = shell.data?.shell.prices;
  const gold = prices?.find((x) => x.instrument === 'GOLD_750');
  const coin = prices?.find((x) => x.instrument === 'EMAMI_COIN');
  const total =
    gold && coin
      ? holdingsEstimateToman({
          cashIrr: BigInt(w.irr.available),
          goldMg: goldTotal,
          coins: coinTotal,
          goldTomanPerGram: BigInt(gold.customerBuyToman),
          coinTomanPerCoin: BigInt(coin.customerBuyToman),
        })
      : null;

  return (
    <>
      <div className="adm-head">
        <div className="adm-head__text">
          <Link to="/customers" className="adm-back">
            <I.BackIcon />
            <span>{t('admin.customers')}</span>
          </Link>
          <div className="adm-head__title-row">
            <h1 className="adm-head__title">{name}</h1>
            <span className="adm-cd__badges">
              <StatusDot tone={st.tone}>{st.label}</StatusDot>
              <span className="adm-tag">{tDynamic(`level.${p.level}`)}</span>
            </span>
          </div>
          <p className="adm-head__sub">
            <span dir="ltr">{formatMaskedMobile(p.mobileMasked)}</span>
            {` · ${t('personal.nationalId')} `}
            <span dir="ltr">{maskedId(p.nationalIdMasked)}</span>
            {` · ${fillMessage(t('admin.cd.memberSince'), { month: formatTehranJalali(new Date(d.memberSince), 'MMMM yyyy') })}`}
          </p>
        </div>
        <div className="adm-actions">
          <Link to="/support" search={{ customerId: id }} className="adm-btn adm-btn--secondary">
            <I.MessageIcon />
            <span>{t('admin.cd.message')}</span>
          </Link>
          {canAdjust ? (
            <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setAdjusting(true)}>
              <I.PencilIcon />
              <span>{t('admin.cd.correction')}</span>
            </button>
          ) : null}
          <button type="button" className={`adm-btn ${p.status === 'BLOCKED' ? 'adm-btn--secondary' : 'adm-btn--danger-soft'}`} onClick={() => setBlocking(true)}>
            <I.BlockIcon />
            <span>{p.status === 'BLOCKED' ? t('admin.unblock') : t('admin.block')}</span>
          </button>
        </div>
      </div>

      <div className="adm-ocards adm-ocards--5">
        <OrderCard label={t('admin.cd.kpi.wallet')} value={toman(w.irr.available)} unit={t('common.toman')} hint={fillMessage(t('admin.cd.kpi.walletHint'), { amount: toman(w.irr.reservedWithdrawal) })} />
        <OrderCard label={t('admin.cd.kpi.pending')} value={toman(w.irr.pendingDeposits)} unit={t('common.toman')} hint={t('admin.cd.kpi.pendingHint')} />
        <OrderCard
          label={t('admin.cd.kpi.gold')}
          value={formatGramsFromMg(goldTotal)}
          unit={t('unit.grams')}
          hint={BigInt(w.goldMg.reserved) > 0n ? fillMessage(t('admin.cd.kpi.goldHint'), { reserved: formatGramsFromMg(BigInt(w.goldMg.reserved)), free: formatGramsFromMg(BigInt(w.goldMg.available)) }) : t('admin.cd.kpi.noReserve')}
        />
        <OrderCard
          label={t('admin.cd.kpi.coins')}
          value={count(coinTotal)}
          unit={t('unit.coins')}
          hint={BigInt(w.coins.reserved) > 0n ? fillMessage(t('admin.cd.kpi.coinsHint'), { n: count(w.coins.reserved) }) : t('admin.cd.kpi.noReserve')}
        />
        <OrderCard label={t('admin.cd.kpi.total')} value={total === null ? '—' : count(total)} unit={t('common.toman')} hint={t('admin.cd.kpi.totalHint')} />
      </div>

      <div className="adm-split">
        <div className="adm-stack">
          <section className="adm-card adm-card--list" aria-label={t('admin.cd.tabs')}>
            <div className="adm-ofilters">
              <div role="radiogroup" aria-label={t('admin.cd.tabs')} className="adm-chips">
                {TABS.map((x) => (
                  <label key={x} className="adm-chip">
                    <input type="radio" name="cdt" checked={tab === x} onChange={() => setTab(x)} />
                    <span>
                      {t(`admin.cd.tab.${x}`)}
                      {x === 'notes' && d.notes.length > 0 ? (
                        <>
                          {' '}
                          <span className="adm-chip__count">{count(d.notes.length)}</span>
                        </>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            {tab === 'orders' ? <OrdersTab customerId={id} total={d.orderCount} /> : null}
            {tab === 'tx' ? <TransactionsTab d={d} /> : null}
            {tab === 'dw' ? <DepositsWithdrawalsTab d={d} /> : null}
            {tab === 'adj' ? <AdjustmentsTab rows={d.adjustments} /> : null}
            {tab === 'delivery' ? <p className="adm-empty adm-card__body">{t('admin.cd.deliverySoon')}</p> : null}
            {tab === 'notes' ? <NotesTab customerId={id} notes={d.notes} onSaved={() => flash.show(t('admin.cd.notes.saved'))} /> : null}
          </section>

          <AdmCard titleId="cd-activity" title={t('admin.cd.activity')}>
            <div className="adm-card__body">
              <ActivityFeed items={d.activity} />
            </div>
          </AdmCard>
        </div>

        <div className="adm-stack">
          <KycCard d={d} />
          <LimitsCard d={d} />
          <SecurityCard d={d} name={name} onRevoked={() => flash.show(t('admin.cd.sec.revoked'))} />
        </div>
      </div>

      {adjusting ? (
        <AdjustBalanceDialog
          customerId={id}
          name={name}
          wallet={w}
          onClose={() => setAdjusting(false)}
          onDone={(message) => {
            setAdjusting(false);
            flash.show(message);
          }}
        />
      ) : null}
      {blocking ? (
        <BlockDialog
          customerId={id}
          name={name}
          blocked={p.status === 'BLOCKED'}
          onClose={() => setBlocking(false)}
          onDone={(blocked) => {
            setBlocking(false);
            flash.show(blocked ? t('admin.cd.blocked') : t('admin.cd.unblocked'));
          }}
        />
      ) : null}
      <Flash message={flash.message} />
    </>
  );
}

function OrdersTab({ customerId, total }: { customerId: string; total: number }) {
  const [offset, setOffset] = useState(0);
  const path = `/v1/staff/orders?q=${encodeURIComponent(customerId)}&offset=${offset}&limit=${ORDERS_PER_PAGE}`;
  const list = useStaffQuery<StaffOrderList>(['staff-orders', 'customer', customerId, offset], path);
  if (list.isPending) return <TableSkeleton />;
  if (list.isError) return <LoadError error={list.error} />;
  const orders = list.data.orders;
  const all = Math.max(total, list.data.total);
  return (
    <>
      <div className="adm-hscroll">
        <table className="adm-tbl adm-cd__orders" aria-label={t('admin.cd.tab.orders')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.desk.number')}</th>
              <th scope="col">{t('admin.desk.type')}</th>
              <th scope="col">{t('admin.desk.asset')}</th>
              <th scope="col">{t('admin.desk.quantity')}</th>
              <th scope="col" className="adm-tbl__end">
                {t('admin.wd.col.amount')}
              </th>
              <th scope="col">{t('admin.cd.col.time')}</th>
              <th scope="col">{t('admin.status')}</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => {
              const s = orderStatus(o);
              return (
                <tr key={o.id}>
                  <td>
                    <Link to="/orders/$id" params={{ id: o.id }} className="adm-tbl__link adm-tbl__link--strong">
                      <bdi>{o.humanCode}</bdi>
                    </Link>
                  </td>
                  <td>
                    <SideChip side={o.side} />
                  </td>
                  <td>{t(`instrument.short.${o.instrument}` as const)}</td>
                  <td>{orderQty(o)}</td>
                  <td className="adm-tbl__end">
                    <span className="adm-tbl__mid">{toman(o.totalIrr)}</span>
                  </td>
                  <td>{lastSeen(o.createdAt)}</td>
                  <td>
                    <StatusDot tone={s.tone}>{s.label}</StatusDot>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {orders.length === 0 ? <p className="adm-empty adm-card__body">{t('admin.cd.noOrders')}</p> : null}
      </div>
      <div className="adm-pager">
        <span className="adm-caption">{fillMessage(t('admin.cd.ordersShowing'), { n: count(orders.length), total: count(all) })}</span>
        <div className="adm-pager__nav">
          <button type="button" className="adm-iconbtn" aria-label={t('admin.orders.prevPage')} title={t('admin.orders.prevPage')} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - ORDERS_PER_PAGE))}>
            <I.ChevronStartIcon />
          </button>
          <span className="adm-pager__page">
            {fillMessage(t('admin.orders.page'), { page: count(Math.floor(offset / ORDERS_PER_PAGE) + 1), pages: count(Math.max(1, Math.ceil(all / ORDERS_PER_PAGE))) })}
          </span>
          <button type="button" className="adm-iconbtn" aria-label={t('admin.orders.nextPage')} title={t('admin.orders.nextPage')} disabled={offset + ORDERS_PER_PAGE >= all} onClick={() => setOffset(offset + ORDERS_PER_PAGE)}>
            <I.ChevronIcon />
          </button>
        </div>
      </div>
    </>
  );
}

const depositTone = (state: string): 'success' | 'danger' | 'warning' => (state === 'APPROVED' ? 'success' : state === 'REJECTED' ? 'danger' : 'warning');
const withdrawalTone = (state: string): 'success' | 'danger' | 'warning' | 'neutral' =>
  state === 'PAID' ? 'success' : state === 'RETURNED' ? 'danger' : state === 'CANCELLED' ? 'neutral' : 'warning';
const depositWord = (state: string): string =>
  state === 'APPROVED' ? t('admin.cd.act.depositApproved') : state === 'REJECTED' ? t('admin.cd.act.depositRejected') : t('admin.cd.act.depositPending');
const withdrawalWord = (state: string): string =>
  state === 'PAID' ? t('admin.cd.act.withdrawalPaid') : state === 'RETURNED' || state === 'CANCELLED' ? t('admin.cd.act.withdrawalReturned') : t('admin.cd.act.withdrawalOpen');

function TransactionsTab({ d }: { d: StaffCustomerDetail }) {
  return (
    <div className="adm-hscroll">
      <table className="adm-tbl" aria-label={t('admin.cd.tab.tx')}>
        <thead>
          <tr>
            <th scope="col">{t('admin.cd.col.kind')}</th>
            <th scope="col" className="adm-tbl__end">
              {t('admin.wd.col.amount')}
            </th>
            <th scope="col">{t('admin.cd.col.time')}</th>
            <th scope="col">{t('admin.status')}</th>
          </tr>
        </thead>
        <tbody>
          {d.transactions.map((x) => (
            <tr key={`${x.kind}-${x.id}`}>
              <td>{x.kind === 'deposit' ? t('admin.cd.tx.deposit') : t('admin.cd.tx.withdraw')}</td>
              <td className="adm-tbl__end">
                <span className="adm-tbl__mid">{toman(x.amountIrr)}</span>
              </td>
              <td>{lastSeen(x.createdAt)}</td>
              <td>
                {x.kind === 'deposit' ? (
                  <StatusDot tone={depositTone(x.state)}>{depositWord(x.state)}</StatusDot>
                ) : (
                  <StatusDot tone={withdrawalTone(x.state)}>{withdrawalWord(x.state)}</StatusDot>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.transactions.length === 0 ? <p className="adm-empty adm-card__body">{t('admin.cd.noTx')}</p> : null}
    </div>
  );
}

function DepositsWithdrawalsTab({ d }: { d: StaffCustomerDetail }) {
  return (
    <div className="adm-hscroll">
      <table className="adm-tbl" aria-label={t('admin.cd.tab.dw')}>
        <thead>
          <tr>
            <th scope="col">{t('admin.cd.col.kind')}</th>
            <th scope="col" className="adm-tbl__end">
              {t('admin.wd.col.amount')}
            </th>
            <th scope="col">{t('admin.cd.col.tracking')}</th>
            <th scope="col">{t('admin.cd.col.time')}</th>
            <th scope="col">{t('admin.status')}</th>
          </tr>
        </thead>
        <tbody>
          {d.deposits.map((x) => (
            <tr key={x.id}>
              <td>
                <Link to="/deposits" className="adm-tbl__link">
                  {t('admin.cd.tx.deposit')}
                </Link>
              </td>
              <td className="adm-tbl__end">
                <span className="adm-tbl__mid">{toman(x.amountIrr)}</span>
              </td>
              <td>
                <span dir="ltr">{x.trackingNumber}</span>
              </td>
              <td>{lastSeen(x.createdAt)}</td>
              <td>
                <StatusDot tone={depositTone(x.state)}>{depositWord(x.state)}</StatusDot>
              </td>
            </tr>
          ))}
          {d.withdrawals.map((x) => (
            <tr key={x.id}>
              <td>
                <Link to="/withdrawals" className="adm-tbl__link">
                  {t('admin.cd.tx.withdraw')}
                </Link>
              </td>
              <td className="adm-tbl__end">
                <span className="adm-tbl__mid">{toman(x.amountIrr)}</span>
              </td>
              <td>
                <span dir="ltr">{x.paidTrackingNumber ?? '—'}</span>
              </td>
              <td>{lastSeen(x.createdAt)}</td>
              <td>
                <StatusDot tone={withdrawalTone(x.state)}>{withdrawalWord(x.state)}</StatusDot>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.deposits.length + d.withdrawals.length === 0 ? <p className="adm-empty adm-card__body">{t('admin.cd.noTx')}</p> : null}
    </div>
  );
}

function NotesTab({ customerId, notes, onSaved }: { customerId: string; notes: StaffCustomerDetail['notes']; onSaved: () => void }) {
  const action = useStaffAction(['staff-customer', customerId]);
  const [text, setText] = useState('');
  const fieldId = `cd-note-${customerId}`;
  return (
    <div className="adm-card__body adm-cd__notes">
      <div className="adm-field">
        <label htmlFor={fieldId} className="adm-field__label">
          {t('admin.cd.notes.label')}
        </label>
        <textarea id={fieldId} className="adm-textarea" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        <span className="adm-caption">{t('admin.cd.notes.hint')}</span>
      </div>
      <div className="adm-actions">
        <button
          type="button"
          className="adm-btn adm-btn--primary adm-btn--sm"
          disabled={action.busy || text.trim() === ''}
          onClick={async () => {
            if ((await action.run(`/v1/staff/customers/${customerId}/notes`, { text: text.trim() })) !== null) {
              setText('');
              onSaved();
            }
          }}
        >
          <I.PlusIcon />
          <span>{t('admin.cd.notes.add')}</span>
        </button>
      </div>
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
      {notes.length === 0 ? (
        <p className="adm-empty">{t('admin.cd.notes.empty')}</p>
      ) : (
        <ol className="adm-tl">
          {notes.map((n) => (
            <li key={n.id} className="adm-tl__item">
              <span className="adm-tl__dot" aria-hidden="true" />
              <span className="adm-tl__text">
                <span className="adm-tl__title adm-cd__note">{n.text}</span>
                <span className="adm-tl__sub">{`${n.authorName} · ${lastSeen(n.createdAt)}`}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function activityText(a: Activity): { title: string; sub: string } {
  const when = lastSeen(a.at);
  switch (a.kind) {
    case 'order': {
      const vars = { side: sideWord(a.side), qty: orderQty(a) };
      const sub = fillMessage(t('admin.cd.act.orderSub'), { when, code: a.humanCode });
      if (a.state === 'COMPLETED') return { title: fillMessage(a.autoApproved ? t('admin.cd.act.orderAuto') : t('admin.cd.act.orderDone'), vars), sub };
      if (a.state === 'REJECTED' || a.state === 'EXPIRED' || a.state === 'FAILED') return { title: fillMessage(t('admin.cd.act.orderNot'), vars), sub };
      return { title: fillMessage(t('admin.cd.act.orderDesk'), vars), sub };
    }
    case 'deposit':
      return { title: fillMessage(t('admin.cd.act.deposit'), { amount: toman(a.amountIrr) }), sub: `${when} · ${depositWord(a.state)}` };
    case 'withdrawal':
      return { title: fillMessage(t('admin.cd.act.withdrawal'), { amount: toman(a.amountIrr) }), sub: `${when} · ${withdrawalWord(a.state)}` };
    case 'login':
      return { title: fillMessage(t('admin.cd.act.login'), { device: deviceWord(a.device) }), sub: when };
    case 'kyc':
      return { title: fillMessage(t('admin.cd.act.kyc'), { level: tDynamic(`level.${a.level}`) }), sub: when };
  }
}

function ActivityFeed({ items }: { items: Activity[] }) {
  if (items.length === 0) return <p className="adm-empty">{t('admin.cd.activity.empty')}</p>;
  return (
    <ol className="adm-tl">
      {items.map((a, i) => {
        const x = activityText(a);
        return (
          <li key={`${a.kind}-${a.id}`} className={`adm-tl__item${i === 0 ? ' adm-tl__item--now' : ''}`}>
            {i < items.length - 1 ? <span className="adm-tl__line" aria-hidden="true" /> : null}
            <span className="adm-tl__dot" aria-hidden="true" />
            <span className="adm-tl__text">
              <span className="adm-tl__title">{x.title}</span>
              <span className="adm-tl__sub">{x.sub}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Check({ ok, title, hint }: { ok: boolean; title: string; hint: string }) {
  return (
    <div className="adm-od__check">
      <span className={ok ? 'adm-od__check-ok' : 'adm-cd__check-wait'} aria-hidden="true">
        {ok ? <I.CheckCircleIcon /> : <I.CircleIcon />}
      </span>
      <span className="adm-cd__check-text">
        <span className="adm-od__check-text">{title}</span>
        <span className="adm-caption">{hint}</span>
      </span>
    </div>
  );
}

const atLeast = (level: string, min: 'L1' | 'L2' | 'L3'): boolean => level >= min;

function KycCard({ d }: { d: StaffCustomerDetail }) {
  const level = d.profile.level;
  const banks = d.instruments.filter((b) => b.status === 'VERIFIED').length;
  return (
    <AdmCard titleId="cd-kyc" title={t('admin.cd.kyc')} actions={<span className="adm-tag">{tDynamic(`level.${level}`)}</span>}>
      <div className="adm-card__body adm-cd__checks">
        <Check ok={atLeast(level, 'L1')} title={t('admin.cd.kyc.mobile')} hint={t('admin.cd.kyc.mobileHint')} />
        <Check ok={atLeast(level, 'L1')} title={t('admin.cd.kyc.identity')} hint={t('admin.cd.kyc.identityHint')} />
        <Check ok={banks > 0} title={fillMessage(t('admin.cd.kyc.banks'), { n: count(banks) })} hint={t('admin.cd.kyc.banksHint')} />
        <Check ok={atLeast(level, 'L3')} title={t('admin.cd.kyc.docs')} hint={atLeast(level, 'L3') ? t('admin.cd.kyc.docsDone') : t('admin.cd.kyc.docsHint')} />
      </div>
    </AdmCard>
  );
}

function LimitRow({ label, usedIrr, capToman }: { label: string; usedIrr: string; capToman: string | null | undefined }) {
  const used = BigInt(usedIrr);
  const usedText = toman(usedIrr);
  if (capToman === undefined) {
    return (
      <div className="adm-cd__limit">
        <div className="adm-cd__limit-row">
          <span className="adm-cd__limit-label">{label}</span>
          <span className="adm-cd__limit-value">{t('admin.cd.limit.notAllowed')}</span>
        </div>
      </div>
    );
  }
  const capIrr = capToman === null ? null : BigInt(capToman) * 10n;
  const pct = capIrr && capIrr > 0n ? Number((used * 100n) / capIrr > 100n ? 100n : (used * 100n) / capIrr) : 0;
  return (
    <div className="adm-cd__limit">
      <div className="adm-cd__limit-row">
        <span className="adm-cd__limit-label">{label}</span>
        <span className="adm-cd__limit-value">
          {capToman === null ? fillMessage(t('admin.cd.limit.noCap'), { used: usedText }) : fillMessage(t('admin.cd.limit.of'), { used: usedText, cap: capText(capToman) })}
        </span>
      </div>
      <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="adm-cd__meter">
        <span className="adm-cd__meter-fill" style={{ inlineSize: `${pct}%` }} />
      </span>
    </div>
  );
}

function LimitsCard({ d }: { d: StaffCustomerDetail }) {
  const tier = d.kyc.tiers[d.profile.level];
  const u = d.limitsUsedToday;
  // a missing tier, or a null buy / withdrawal cap at a tier, means the level may not do it at all (as the server checks)
  const buyCap = tier ? (tier.dailyBuyToman ?? undefined) : undefined;
  const withdrawCap = tier ? (tier.dailyWithdrawalToman ?? undefined) : undefined;
  return (
    <AdmCard titleId="cd-limits" title={t('admin.cd.limits')}>
      <div className="adm-card__body adm-cd__limits">
        <LimitRow label={t('admin.cd.limit.buy')} usedIrr={u.buyIrr} capToman={buyCap} />
        <LimitRow label={t('admin.cd.limit.sell')} usedIrr={u.sellIrr} capToman={tier ? null : undefined} />
        <LimitRow label={t('admin.cd.limit.withdraw')} usedIrr={u.withdrawalIrr} capToman={withdrawCap} />
        <Link to="/settings" className="adm-btn adm-btn--ghost adm-btn--sm adm-cd__limits-edit">
          <span>{t('admin.cd.limit.change')}</span>
        </Link>
      </div>
    </AdmCard>
  );
}

function SecurityCard({ d, name, onRevoked }: { d: StaffCustomerDetail; name: string; onRevoked: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const action = useStaffAction(['staff-customer', d.profile.customerId]);
  const s = d.security;
  const banks = d.instruments.filter((b) => b.status === 'VERIFIED').length;
  return (
    <AdmCard titleId="cd-security" title={t('admin.cd.security')}>
      <div className="adm-card__body adm-cd__security">
        <dl className="adm-glance">
          <div className="adm-glance__row">
            <dt>{t('admin.cd.sec.last')}</dt>
            <dd>{s.lastLoginAt ? `${lastSeen(s.lastLoginAt)} · ${deviceWord(s.lastLoginDevice)}` : '—'}</dd>
          </div>
          <div className="adm-glance__row">
            <dt>{t('admin.cd.sec.devices')}</dt>
            <dd>{count(s.activeSessions)}</dd>
          </div>
          <div className="adm-glance__row">
            <dt>{t('admin.cd.sec.passcode')}</dt>
            <dd>{s.passcodeEnabled ? t('admin.cd.sec.passcodeOn') : t('admin.cd.sec.passcodeOff')}</dd>
          </div>
          <div className="adm-glance__row">
            <dt>{t('admin.cd.sec.banks')}</dt>
            <dd>{fillMessage(t('admin.cd.sec.banksValue'), { n: count(banks) })}</dd>
          </div>
        </dl>
        <button type="button" className="adm-btn adm-btn--secondary" disabled={s.activeSessions === 0} onClick={() => setConfirm(true)}>
          <I.LogoutIcon size={18} />
          <span>{t('admin.cd.sec.revoke')}</span>
        </button>
      </div>
      {confirm ? (
        <Dialog
          isOpen
          onOpenChange={(o) => (o ? undefined : setConfirm(false))}
          role="alertdialog"
          className="adm-dlg"
          title={t('admin.cd.sec.revokeTitle')}
          footer={
            <>
              <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setConfirm(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--danger"
                disabled={action.busy}
                onClick={async () => {
                  if ((await action.run(`/v1/staff/customers/${d.profile.customerId}/sessions/revoke`)) !== null) {
                    setConfirm(false);
                    onRevoked();
                  }
                }}
              >
                {t('admin.cd.sec.revoke')}
              </button>
            </>
          }
        >
          <div className="adm-dlg__body">
            <p className="adm-dlg__text">{fillMessage(t('admin.cd.sec.revokeHint'), { name })}</p>
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </div>
        </Dialog>
      ) : null}
    </AdmCard>
  );
}

function BlockDialog({ customerId, name, blocked, onClose, onDone }: { customerId: string; name: string; blocked: boolean; onClose: () => void; onDone: (blocked: boolean) => void }) {
  const action = useStaffAction(['staff-customer', customerId]);
  const [reason, setReason] = useState('');
  const fieldId = `cd-block-${customerId}`;
  const next = blocked ? 'ACTIVE' : 'BLOCKED';
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={`${blocked ? t('admin.unblock') : t('admin.block')} · ${name}`}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`adm-btn ${blocked ? 'adm-btn--primary' : 'adm-btn--danger'}`}
            disabled={action.busy || reason.trim() === ''}
            onClick={async () => {
              if ((await action.run(`/v1/staff/customers/${customerId}/status`, { status: next, reason: reason.trim() })) !== null) onDone(next === 'BLOCKED');
            }}
          >
            {blocked ? t('admin.unblock') : t('admin.block')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        {blocked ? null : <p className="adm-dlg__text">{t('admin.cd.blockHint')}</p>}
        <div className="adm-field">
          <label htmlFor={fieldId} className="adm-field__label">
            {t('admin.cd.blockReason')}
          </label>
          <textarea id={fieldId} className="adm-textarea" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}
