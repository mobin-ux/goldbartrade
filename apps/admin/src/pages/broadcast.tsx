import {
  BROADCAST_AUDIENCES,
  BROADCAST_BODY_MAX,
  BROADCAST_CHANNELS,
  BROADCAST_TITLE_MAX,
  type BroadcastAudience,
  type BroadcastChannel,
  type StaffBroadcastList,
  type StaffBroadcastRow,
} from '@sharghi/contracts';
import { fillMessage, formatDayLabel, formatTehranJalali, parseTehranJalali, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Button, Dialog } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash } from './common.js';

/* AdminBroadcast.dc.html: write a message to a group of customers, send it now or later, see what went out. */

const KEY = ['staff-broadcasts'] as const;
const HOUR = 3_600_000;
/** Tehran is 3:30 ahead of UTC (no daylight saving), so its full hours fall on UTC half hours. */
const HALF_HOUR = HOUR / 2;

const grouped = (n: number): string => toPersianDigits(n.toLocaleString('en-US').replace(/,/g, '٬'));
const audienceName = (a: BroadcastAudience, days: number): string => fillMessage(t(`admin.bc.aud.${a}`), { n: toPersianDigits(days) });
/** "دیروز ۱۸:۰۰", "۱۸ آبان ۱۰:۳۰". */
const whenText = (iso: string): string => `${formatDayLabel(new Date(iso))} ${formatTehranJalali(new Date(iso), 'HH:mm')}`;
/** A full Tehran hour, one to two hours from now, as the date field is written ("۱۴۰۵/۰۹/۲۸ ۱۸:۰۰"). */
const suggestedTime = (): string => formatTehranJalali(new Date(Math.ceil((Date.now() + HOUR + HALF_HOUR) / HOUR) * HOUR - HALF_HOUR), 'yyyy/MM/dd HH:mm');

export function BroadcastPage() {
  const list = useStaffQuery<StaffBroadcastList>(KEY, '/v1/staff/broadcasts', { refetchIntervalMs: 30_000 });
  const flash = useFlash();
  const [channel, setChannel] = useState<BroadcastChannel>('IN_APP');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  return (
    <>
      <AdmPageHead title={t('admin.nav.broadcast')} subtitle={t('admin.bc.subtitle')} />
      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
        <LoadError error={list.error} />
      ) : (
        <div className="adm-split adm-bc">
          <div className="adm-stack">
            <Composer
              list={list.data}
              channel={channel}
              title={title}
              body={body}
              onChannel={setChannel}
              onTitle={setTitle}
              onBody={setBody}
              onDone={(message) => {
                setTitle('');
                setBody('');
                flash.show(message);
              }}
            />
            <SentCard rows={list.data.broadcasts} onFlash={flash.show} />
          </div>
          <div className="adm-stack">
            <PreviewCard channel={channel} title={title.trim()} body={body.trim()} bannerDays={list.data.bannerDays} />
            <AutomaticCard />
          </div>
        </div>
      )}
      <Flash message={flash.message} />
    </>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="adm-field__hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function Composer({
  list,
  channel,
  title,
  body,
  onChannel,
  onTitle,
  onBody,
  onDone,
}: {
  list: StaffBroadcastList;
  channel: BroadcastChannel;
  title: string;
  body: string;
  onChannel: (c: BroadcastChannel) => void;
  onTitle: (v: string) => void;
  onBody: (v: string) => void;
  onDone: (message: string) => void;
}) {
  const [audience, setAudience] = useState<BroadcastAudience>('ALL');
  const [later, setLater] = useState(false);
  const [at, setAt] = useState('');
  const [confirming, setConfirming] = useState(false);
  const action = useStaffAction(KEY);
  const count = list.audiences[audience];
  const due = later ? parseTehranJalali(at) : null;
  // the server checks this again on its own clock
  const dueOk = !later || (due !== null && due.getTime() > Date.now());
  const ready = title.trim() !== '' && body.trim() !== '' && dueOk && (later || count > 0);

  async function submit() {
    const res = await action.run('/v1/staff/broadcasts', {
      channel,
      audience,
      title: title.trim(),
      body: body.trim(),
      scheduledAt: due ? due.toISOString() : null,
    });
    setConfirming(false);
    if (res === null) return;
    onDone(t(later ? 'admin.bc.scheduledToast' : 'admin.bc.sentToast'));
    setLater(false);
  }

  return (
    <AdmCard titleId="bc-t" title={t('admin.bc.new')}>
      <div className="adm-card__body adm-bc__form">
        <div className="adm-bc__pair">
          <Field id="bch" label={t('admin.bc.channel')}>
            <span className="adm-inp">
              <select id="bch" value={channel} onChange={(e) => onChannel(e.target.value as BroadcastChannel)}>
                {BROADCAST_CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {t(`admin.bc.ch.${c}`)}
                  </option>
                ))}
                <option disabled>{t('admin.bc.ch.sms')}</option>
                <option disabled>{t('admin.bc.ch.both')}</option>
              </select>
            </span>
          </Field>
          <Field id="baud" label={t('admin.bc.audience')} hint={t('admin.bc.audienceHint')}>
            <span className="adm-inp">
              <select id="baud" value={audience} aria-describedby="baud-hint" onChange={(e) => setAudience(e.target.value as BroadcastAudience)}>
                {BROADCAST_AUDIENCES.map((a) => (
                  <option key={a} value={a}>
                    {audienceName(a, list.noTradeDays)}
                  </option>
                ))}
              </select>
            </span>
          </Field>
        </div>
        <Field id="btit" label={t('admin.bc.titleField')}>
          <span className="adm-inp adm-bc__text">
            <input id="btit" value={title} maxLength={BROADCAST_TITLE_MAX} onChange={(e) => onTitle(e.target.value)} />
          </span>
        </Field>
        <Field id="btxt" label={t('admin.bc.body')} hint={fillMessage(t('admin.bc.chars'), { n: toPersianDigits(body.length), max: toPersianDigits(BROADCAST_BODY_MAX) })}>
          <textarea id="btxt" className="adm-textarea" rows={3} value={body} maxLength={BROADCAST_BODY_MAX} aria-describedby="btxt-hint" onChange={(e) => onBody(e.target.value)} />
        </Field>
        <div className="adm-bc__pair">
          <Field id="bwhen" label={t('admin.bc.when')}>
            <span className="adm-inp">
              <select
                id="bwhen"
                value={later ? 'later' : 'now'}
                onChange={(e) => {
                  const on = e.target.value === 'later';
                  setLater(on);
                  if (on) setAt(suggestedTime());
                }}
              >
                <option value="now">{t('admin.bc.now')}</option>
                <option value="later">{t('admin.bc.later')}</option>
              </select>
            </span>
          </Field>
          {later ? (
            <Field id="bdt" label={t('admin.bc.at')} hint={dueOk && due ? formatTehranJalali(due, 'EEEE d MMMM · HH:mm') : t('admin.bc.atBad')}>
              <span className="adm-inp" data-invalid={dueOk ? undefined : 'true'}>
                <input id="bdt" dir="ltr" value={at} aria-invalid={!dueOk || undefined} aria-describedby="bdt-hint" onChange={(e) => setAt(e.target.value)} />
              </span>
            </Field>
          ) : null}
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
        <div className="adm-bc__foot">
          <span className="adm-bc__count">{fillMessage(t(later ? 'admin.bc.recipientsLater' : 'admin.bc.recipients'), { n: grouped(count) })}</span>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={!ready || action.busy}
            onClick={() => (later ? void submit() : setConfirming(true))}
          >
            {later ? <I.MarketIcon size={18} /> : <I.BroadcastIcon size={18} />}
            <span>{t(later ? 'admin.bc.schedule' : 'admin.bc.send')}</span>
          </button>
        </div>
      </div>
      {confirming ? (
        <Dialog
          isOpen
          onOpenChange={(o) => (o ? undefined : setConfirming(false))}
          role="alertdialog"
          className="adm-dlg"
          title={fillMessage(t('admin.bc.confirmTitle'), { n: grouped(count) })}
          description={fillMessage(t('admin.bc.confirmText'), { title: title.trim() })}
          footer={
            <>
              <Button variant="secondary" onPress={() => setConfirming(false)}>
                {t('common.cancel')}
              </Button>
              <Button loading={action.busy} isDisabled={action.busy} onPress={() => void submit()}>
                {t('admin.bc.send')}
              </Button>
            </>
          }
        >
          {null}
        </Dialog>
      ) : null}
    </AdmCard>
  );
}

const openedText = (r: StaffBroadcastRow): string => (r.recipients ? `${toPersianDigits(Math.round((r.opened / r.recipients) * 100))}٪` : '—');

function SentCard({ rows, onFlash }: { rows: StaffBroadcastRow[]; onFlash: (m: string) => void }) {
  const action = useStaffAction(KEY);
  return (
    <AdmCard titleId="bh-t" title={t('admin.bc.list')} flushTable>
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
      {rows.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.bc.empty')}</p>
      ) : (
        <div className="adm-hscroll">
          <table className="adm-tbl" aria-label={t('admin.bc.listAria')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.bc.titleField')}</th>
                <th scope="col">{t('admin.bc.channel')}</th>
                <th scope="col" className="adm-num">
                  {t('admin.bc.audience')}
                </th>
                <th scope="col" className="adm-num adm-o1">
                  {t('admin.bc.opened')}
                </th>
                <th scope="col">{t('admin.bc.time')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="adm-bc__row-title" title={r.body}>
                      {r.title}
                    </span>
                  </td>
                  <td>{t(`admin.bc.chShort.${r.channel}`)}</td>
                  <td className="adm-num">{r.recipients === null ? '—' : grouped(r.recipients)}</td>
                  <td className="adm-num adm-o1">{openedText(r)}</td>
                  <td>
                    {r.status === 'SENT' && r.sentAt ? (
                      whenText(r.sentAt)
                    ) : r.status === 'CANCELLED' ? (
                      <StatusDot tone="neutral">{t('admin.bc.cancelled')}</StatusDot>
                    ) : (
                      <span className="adm-bc__waiting">
                        <StatusDot tone="warning">{fillMessage(t('admin.bc.scheduledFor'), { time: whenText(r.scheduledAt) })}</StatusDot>
                        <button
                          type="button"
                          className="adm-btn adm-btn--ghost adm-btn--sm"
                          aria-label={`${t('admin.bc.cancel')} · ${r.title}`}
                          disabled={action.busy}
                          onClick={() => void action.run(`/v1/staff/broadcasts/${r.id}/cancel`).then((res) => res !== null && onFlash(t('admin.bc.cancelledToast')))}
                        >
                          {t('admin.bc.cancel')}
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdmCard>
  );
}

/** The message as the phone shows it. */
function PreviewCard({ channel, title, body, bannerDays }: { channel: BroadcastChannel; title: string; body: string; bannerDays: number }) {
  return (
    <AdmCard titleId="pv-t" title={t(`admin.bc.preview.${channel}`)}>
      <div className="adm-card__body">
        <div className="adm-bc__phone">
          <div className="adm-bc__note">
            <span className="adm-bc__tile">
              <I.BroadcastIcon size={20} />
            </span>
            <span className="adm-bc__note-text">
              <span className="adm-bc__note-title">{title || t('admin.bc.previewTitle')}</span>
              <span className="adm-bc__note-body">{body || t('admin.bc.previewBody')}</span>
            </span>
          </div>
        </div>
        {channel === 'HOME_BANNER' ? <p className="adm-field__hint">{fillMessage(t('admin.bc.bannerNote'), { n: toPersianDigits(bannerDays) })}</p> : null}
      </div>
    </AdmCard>
  );
}

/** What the system sends by itself. Shown for information: none of these can be turned off here (P6-48). */
const AUTOMATIC: ReadonlyArray<{ id: string; title: MessageKey; hint: MessageKey; on: boolean }> = [
  { id: 'order', title: 'admin.bc.auto.order', hint: 'admin.bc.auto.orderHint', on: true },
  { id: 'orderFailed', title: 'admin.bc.auto.orderFailed', hint: 'admin.bc.auto.orderFailedHint', on: true },
  { id: 'deposit', title: 'admin.bc.auto.deposit', hint: 'admin.bc.auto.depositHint', on: true },
  { id: 'withdrawal', title: 'admin.bc.auto.withdrawal', hint: 'admin.bc.auto.withdrawalHint', on: true },
  { id: 'market', title: 'admin.bc.auto.market', hint: 'admin.bc.auto.marketHint', on: false },
  { id: 'price', title: 'admin.bc.auto.price', hint: 'admin.bc.auto.priceHint', on: true },
];

function AutomaticCard() {
  return (
    <AdmCard titleId="au-t" title={t('admin.bc.auto')} caption={t('admin.bc.autoNote')}>
      <div className="adm-card__body adm-bc__auto">
        {AUTOMATIC.map((a) => (
          <div key={a.id} className="adm-bc__auto-row">
            <span className="adm-bc__auto-text">
              <span className="adm-bc__auto-title">{t(a.title)}</span>
              <span className="adm-bc__auto-hint">{t(a.hint)}</span>
            </span>
            <label className="adm-switch">
              <input type="checkbox" role="switch" className="adm-switch__input" aria-label={t(a.title)} checked={a.on} readOnly disabled />
              <span className="adm-switch__track" aria-hidden="true">
                <span className="adm-switch__knob" />
              </span>
            </label>
          </div>
        ))}
      </div>
    </AdmCard>
  );
}
