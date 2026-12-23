import {
  ORDER_STATES,
  STAFF_SUPPORT_TABS,
  type OrderStateCode,
  type CannedReply,
  type StaffSupportDetail,
  type StaffSupportList,
  type StaffSupportRow,
  type SupportLinkView,
} from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, formatTomanFromRial, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash, type StatusDotTone } from './common.js';
import { OrderCard, orderStatus } from './orders.js';

/* AdminSupport.dc.html: the ticket queue, the thread, ready replies, internal notes and assignment. */

type Tab = (typeof STAFF_SUPPORT_TABS)[number];
const KEY = ['staff-support'] as const;
const CANNED_KEY = ['staff-support-canned'] as const;

/** "۳ دقیقه", "۴ ساعت ۱۰ دقیقه", "دیروز" (the board's list times). */
export function agoText(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return t('admin.sup.ago.now');
  if (minutes < 60) return fillMessage(t('admin.sup.ago.minutes'), { n: toPersianDigits(minutes) });
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 || h >= 3
      ? fillMessage(t('admin.sup.ago.hours'), { n: toPersianDigits(h) })
      : fillMessage(t('admin.sup.ago.hoursMinutes'), { h: toPersianDigits(h), m: toPersianDigits(m) });
  }
  if (minutes < 48 * 60) return t('admin.sup.ago.yesterday');
  return formatTehranJalali(new Date(iso), 'd MMMM');
}

function stateDot(state: StaffSupportRow['state']): { tone: StatusDotTone; label: string } {
  if (state === 'OVERDUE') return { tone: 'danger', label: t('admin.sup.st.OVERDUE') };
  if (state === 'OPEN') return { tone: 'warning', label: t('admin.sup.st.OPEN') };
  if (state === 'WAITING_CUSTOMER') return { tone: 'neutral', label: t('admin.sup.st.WAITING_CUSTOMER') };
  return { tone: 'neutral', label: t('admin.sup.st.CLOSED') };
}

const nameOf = (c: { name: string | null }): string => c.name ?? '—';

export function SupportPage() {
  const search = useSearch({ strict: false }) as { customerId?: string };
  const navigate = useNavigate();
  const customerId = search.customerId;
  const [tab, setTab] = useState<Tab>('open');
  const [q, setQ] = useState('');
  const needle = useDeferredValue(q.trim());
  const [selected, setSelected] = useState<string | null>(null);
  const [canned, setCanned] = useState(false);
  const flash = useFlash();
  const params = new URLSearchParams({ tab });
  if (customerId) params.set('customerId', customerId);
  if (needle) params.set('q', needle.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))));
  const list = useStaffQuery<StaffSupportList>([...KEY, tab, customerId ?? '', needle], `/v1/staff/support/tickets?${params.toString()}`, { refetchIntervalMs: 15_000 });
  const d = list.data;
  const rows = d?.tickets ?? [];
  const current = selected ?? rows[0]?.id ?? null;

  return (
    <>
      <AdmPageHead title={t('admin.nav.support')} subtitle={t('admin.sup.subtitle')}>
        <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setCanned(true)}>
          <I.MessageIcon />
          <span>{t('admin.sup.canned')}</span>
        </button>
      </AdmPageHead>
      {d ? (
        <div className="adm-ocards">
          <OrderCard
            label={t('admin.sup.kpi.open')}
            value={toPersianDigits(d.kpis.open)}
            hint={d.kpis.overdue > 0 ? fillMessage(t('admin.sup.kpi.overdue'), { n: toPersianDigits(d.kpis.overdue) }) : t('admin.sup.kpi.inTime')}
          />
          <OrderCard
            label={t('admin.sup.kpi.first')}
            value={d.kpis.avgFirstResponseMinutes === null ? '—' : toPersianDigits(d.kpis.avgFirstResponseMinutes)}
            unit={t('admin.sup.kpi.minutes')}
            hint={fillMessage(t('admin.sup.kpi.target'), { n: toPersianDigits(d.kpis.targetMinutes) })}
          />
          <OrderCard label={t('admin.sup.kpi.closed')} value={toPersianDigits(d.kpis.closedToday)} hint={t('admin.sup.kpi.closedHint')} />
        </div>
      ) : null}

      {customerId ? (
        <div className="adm-sup__scope">
          <span>{t('admin.sup.forCustomer')}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void navigate({ to: '/support', search: {} })}>
            {t('admin.sup.showAll')}
          </button>
        </div>
      ) : null}

      <div className="adm-split adm-sup">
        <section className="adm-card adm-card--list" aria-labelledby="sup-list-t">
          <div className="adm-card__head">
            <h2 id="sup-list-t" className="adm-card__title">
              {t('admin.sup.list')}
            </h2>
          </div>
          <div className="adm-ofilters">
            <div role="radiogroup" aria-label={t('admin.sup.filter')} className="adm-chips">
              {STAFF_SUPPORT_TABS.map((x) => (
                <label key={x} className="adm-chip">
                  <input
                    type="radio"
                    name="sup-tab"
                    checked={tab === x}
                    onChange={() => {
                      setTab(x);
                      setSelected(null);
                    }}
                  />
                  <span>
                    {t(`admin.sup.tab.${x}`)}
                    {x !== 'closed' && d && d.counts[x] > 0 ? (
                      <>
                        {' '}
                        <span className="adm-chip__count">{toPersianDigits(d.counts[x])}</span>
                      </>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
            <div className="adm-ofilters__tools">
              <label className="adm-osearch">
                <I.SearchIcon size={16} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.sup.search')} aria-label={t('admin.sup.search')} />
              </label>
            </div>
          </div>
          {list.isPending ? (
            <TableSkeleton />
          ) : list.isError || !d ? (
            <LoadError error={list.error} />
          ) : rows.length === 0 ? (
            <p className="adm-empty adm-card__body">{t('admin.sup.empty')}</p>
          ) : (
            <div className="adm-sup__list">
              {rows.map((r) => {
                const st = stateDot(r.state);
                return (
                  <button key={r.id} type="button" className="adm-sup__row" aria-pressed={r.id === current} onClick={() => setSelected(r.id)}>
                    <span className="adm-sup__row-top">
                      <span className="adm-sup__name">{nameOf(r.customer)}</span>
                      <span className="adm-sup__ago">{agoText(r.lastMessageAt)}</span>
                    </span>
                    <span className="adm-sup__subject">{r.subject}</span>
                    <span className="adm-sup__tags">
                      <span className="adm-sup__topic">{t(`admin.sup.topic.${r.topic}`)}</span>
                      <StatusDot tone={st.tone}>{st.label}</StatusDot>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <div className="adm-stack">
          {current ? (
            <TicketCard key={current} id={current} onFlash={flash.show} />
          ) : (
            <AdmCard titleId="th-t" title={t('admin.nav.support')}>
              <p className="adm-empty adm-card__body">{t('admin.sup.pick')}</p>
            </AdmCard>
          )}
        </div>
      </div>
      {canned ? <CannedDialog onClose={() => setCanned(false)} onFlash={flash.show} /> : null}
      <Flash message={flash.message} />
    </>
  );
}

const WD_STATE: Record<string, MessageKey> = {
  REQUESTED: 'admin.wd.st.requested',
  ON_HOLD: 'admin.wd.st.hold',
  READY: 'admin.wd.st.ready',
  SECOND_APPROVAL: 'admin.wd.st.ready',
  PAID: 'admin.wd.st.paid',
  RETURNED: 'admin.wd.st.returned',
  CANCELLED: 'admin.wd.st.cancelled',
};
const DLV_STATE: Record<string, MessageKey> = {
  REQUESTED: 'admin.dlv.st.REQUESTED',
  READY: 'admin.dlv.st.READY',
  DELIVERED: 'admin.dlv.st.DELIVERED',
  CANCELLED: 'admin.dlv.st.CANCELLED',
};
const isOrderState = (s: string): s is OrderStateCode => (ORDER_STATES as readonly string[]).includes(s);

/** "سفارش #SG-48222 · در میز" — the linked item under the first message. */
function linkLine(link: SupportLinkView): { what: string; code: string; state: string } {
  if (link.type === 'order') {
    return { what: t('admin.sup.link.order'), code: link.code ?? '', state: isOrderState(link.state) ? orderStatus({ state: link.state, autoApproved: false }).label : link.state };
  }
  if (link.type === 'delivery') {
    const key = DLV_STATE[link.state];
    return { what: t('admin.sup.link.delivery'), code: link.code ?? '', state: key ? t(key) : link.state };
  }
  const amount = link.amountIrr ? `${formatTomanFromRial(link.amountIrr)} ${t('common.toman')}` : '';
  if (link.type === 'withdrawal') {
    const key = WD_STATE[link.state];
    return { what: t('admin.sup.link.withdrawal'), code: amount, state: key ? t(key) : link.state };
  }
  const dep: MessageKey = link.state === 'APPROVED' ? 'tx.done' : link.state === 'REJECTED' ? 'tx.failed' : 'tx.pending';
  return { what: t('admin.sup.link.deposit'), code: amount, state: t(dep) };
}

function LinkTo({ link, children }: { link: SupportLinkView; children: string }) {
  if (link.type === 'order') {
    return (
      <Link to="/orders/$id" params={{ id: link.id }} className="adm-sup__link-code">
        <bdi>{children}</bdi>
      </Link>
    );
  }
  const to = link.type === 'delivery' ? '/delivery' : link.type === 'deposit' ? '/deposits' : '/withdrawals';
  return (
    <Link to={to} className="adm-sup__link-code">
      <bdi>{children}</bdi>
    </Link>
  );
}

function TicketCard({ id, onFlash }: { id: string; onFlash: (m: string) => void }) {
  const q = useStaffQuery<StaffSupportDetail>([...KEY, 'detail', id], `/v1/staff/support/tickets/${id}`, { refetchIntervalMs: 15_000 });
  const me = useStaffQuery<{ staff: { id: string } }>(['staff-me'], '/v1/staff/auth/me');
  const replies = useStaffQuery<{ replies: CannedReply[] }>(CANNED_KEY, '/v1/staff/support/replies');
  const action = useStaffAction(KEY);
  const [text, setText] = useState('');
  if (q.isPending) {
    return (
      <AdmCard titleId="th-t" title={t('admin.nav.support')}>
        <TableSkeleton />
      </AdmCard>
    );
  }
  if (q.isError) return <LoadError error={q.error} />;
  const { ticket: x, messages, agents } = q.data;
  const closed = x.state === 'CLOSED';
  const name = nameOf(x.customer);
  const myId = me.data?.staff.id ?? null;
  const ready = (replies.data?.replies ?? []).filter((r) => r.active);
  const busy = action.busy;

  async function post(path: string, body: unknown, done: string, clear = false) {
    if ((await action.run(`/v1/staff/support/tickets/${id}/${path}`, body)) === null) return;
    if (clear) setText('');
    onFlash(done);
  }

  return (
    <section className="adm-card adm-sup__thread" aria-labelledby="th-t">
      <div className="adm-sup__head">
        <div className="adm-sup__head-text">
          <h2 id="th-t" className="adm-card__title">
            {x.subject}
          </h2>
          <p className="adm-caption">
            {fillMessage(t('admin.sup.meta'), {
              name,
              level: t(`level.${x.customer.level}`),
              topic: t(`admin.sup.topic.${x.topic}`),
              hours: toPersianDigits(x.replyHours),
            })}
          </p>
        </div>
        <div className="adm-actions">
          <Link to="/customers/$id" params={{ id: x.customer.id }} className="adm-btn adm-btn--ghost adm-btn--sm">
            <span>{t('admin.sup.profile')}</span>
          </Link>
          {closed ? null : (
            <div className="adm-inp adm-sup__assign">
              <select
                aria-label={t('admin.sup.assign')}
                value={x.assignee?.id ?? ''}
                disabled={busy}
                onChange={(e) => void post('assign', { staffId: e.target.value === '' ? null : e.target.value }, t('admin.sup.assigned'))}
              >
                {x.assignee ? null : <option value="">{t('admin.sup.unassigned')}</option>}
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {fillMessage(t('admin.sup.assignTo'), { name: a.id === myId ? t('admin.sup.me') : a.name })}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
      <div className="adm-sup__body">
        <ol className="adm-sup__msgs">
          {messages.map((m, k) => {
            const who = m.author === 'customer' ? name : (m.staffName ?? '—');
            const time = formatTehranJalali(new Date(m.createdAt), 'HH:mm');
            return (
              <li key={m.id} className={`adm-sup__msg adm-sup__msg--${m.internal ? 'note' : m.author}`}>
                <div className="adm-sup__bubble">{m.body}</div>
                <span className="adm-sup__who">{m.internal ? `${fillMessage(t('admin.sup.staffNote'), { name: who })} · ${time}` : `${who} · ${time}`}</span>
                {k === 0 && x.link ? <LinkBar link={x.link} /> : null}
              </li>
            );
          })}
        </ol>
        {closed ? (
          <p className="adm-empty">{t('admin.sup.closedNote')}</p>
        ) : (
          <div className="adm-sup__composer">
            {ready.length > 0 ? (
              <div className="adm-sup__chips">
                {ready.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="adm-sup__chip"
                    onClick={() => {
                      setText(r.body);
                      onFlash(t('admin.sup.cannedPut'));
                    }}
                  >
                    {r.title}
                  </button>
                ))}
              </div>
            ) : null}
            <textarea
              className="adm-textarea"
              aria-label={t('admin.sup.replyLabel')}
              placeholder={fillMessage(t('admin.sup.replyTo'), { name })}
              rows={3}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
            <div className="adm-sup__buttons">
              <button type="button" className="adm-btn adm-btn--ghost" disabled={busy || text.trim() === ''} onClick={() => void post('note', { body: text.trim() }, t('admin.sup.noteToast'), true)}>
                <I.LockIcon />
                <span>{t('admin.sup.note')}</span>
              </button>
              <div className="adm-actions">
                <button type="button" className="adm-btn adm-btn--secondary" disabled={busy} onClick={() => void post('close', {}, t('admin.sup.closed'))}>
                  <span>{t('admin.sup.close')}</span>
                </button>
                <button type="button" className="adm-btn adm-btn--primary" disabled={busy || text.trim() === ''} onClick={() => void post('reply', { body: text.trim() }, t('admin.sup.sent'), true)}>
                  <I.MessageIcon />
                  <span>{t('admin.sup.send')}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function LinkBar({ link }: { link: SupportLinkView }) {
  const l = linkLine(link);
  return (
    <div className="adm-sup__linkbar">
      <I.OrdersIcon size={16} />
      <span>{`${l.what} `}</span>
      <LinkTo link={link}>{l.code}</LinkTo>
      <span>{` · ${l.state}`}</span>
    </div>
  );
}

/* ───────── ready replies ───────── */

function CannedDialog({ onClose, onFlash }: { onClose: () => void; onFlash: (m: string) => void }) {
  const q = useStaffQuery<{ replies: CannedReply[] }>(CANNED_KEY, '/v1/staff/support/replies');
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg adm-dlg--wide"
      title={t('admin.sup.canned')}
      footer={
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
          {t('admin.close')}
        </button>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.sup.cannedHint')}</p>
        {q.isPending ? <TableSkeleton /> : q.isError ? <LoadError error={q.error} /> : null}
        {q.data && q.data.replies.length === 0 ? <p className="adm-empty">{t('admin.sup.cannedEmpty')}</p> : null}
        {(q.data?.replies ?? []).map((r) => (
          <CannedForm key={r.id} reply={r} onFlash={onFlash} />
        ))}
        <CannedForm reply={null} onFlash={onFlash} />
      </div>
    </Dialog>
  );
}

function CannedForm({ reply, onFlash }: { reply: CannedReply | null; onFlash: (m: string) => void }) {
  const action = useStaffAction(CANNED_KEY);
  const [title, setTitle] = useState(reply?.title ?? '');
  const [body, setBody] = useState(reply?.body ?? '');
  const [active, setActive] = useState(reply?.active ?? true);
  const idp = reply ? reply.id.slice(-6) : 'new';
  const dirty = reply === null ? title.trim() !== '' && body.trim() !== '' : title.trim() !== reply.title || body.trim() !== reply.body || active !== reply.active;
  async function save() {
    const res = reply
      ? await action.run(`/v1/staff/support/replies/${reply.id}`, {
          ...(title.trim() !== reply.title ? { title: title.trim() } : {}),
          ...(body.trim() !== reply.body ? { body: body.trim() } : {}),
          ...(active !== reply.active ? { active } : {}),
        })
      : await action.run('/v1/staff/support/replies', { title: title.trim(), body: body.trim() });
    if (res === null) return;
    if (!reply) {
      setTitle('');
      setBody('');
    }
    onFlash(t('admin.sup.cannedSaved'));
  }
  return (
    <fieldset className="adm-sup__canned">
      <legend className="adm-field__label">{reply ? reply.title : t('admin.sup.cannedAdd')}</legend>
      <div className="adm-inp">
        <input id={`cr-t-${idp}`} aria-label={t('admin.sup.cannedTitle')} placeholder={t('admin.sup.cannedTitle')} maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <textarea className="adm-textarea" aria-label={t('admin.sup.cannedBody')} placeholder={t('admin.sup.cannedBody')} rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="adm-sup__buttons">
        {reply ? (
          <label className="adm-sup__active">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>{t('admin.sup.cannedActive')}</span>
          </label>
        ) : (
          <span />
        )}
        <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={!dirty || action.busy || title.trim() === '' || body.trim() === ''} onClick={() => void save()}>
          {reply ? t('admin.sup.cannedSave') : t('admin.sup.cannedAdd')}
        </button>
      </div>
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
    </fieldset>
  );
}
