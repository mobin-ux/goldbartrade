import { INSTRUMENT_CODES, TRADE_SIDES, WEEKDAY_CODES, type InstrumentCode, type SpecialDayView, type StaffMarketView, type TradeSide } from '@sharghi/contracts';
import { fillMessage, formatGramsFromMg, formatPpmPercent, formatTehranJalali, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash, when } from './common.js';

const INVALIDATE = ['staff-market'] as const;
type Session = StaffMarketView['tradingHours']['weekly'][number]['sessions'][number];
type Weekday = (typeof WEEKDAY_CODES)[number];

/** "09:00" → "۹:۰۰", as the board writes hours. */
const hm = (v: string): string => toPersianDigits(v.replace(/^0(?=\d:)/, ''));
const range = (from: string, to: string): string => fillMessage(t('admin.market.range'), { from, to });
/** mg as grams without trailing zeros, as the board writes caps: 50000 → "۵۰". */
const grams = (mg: string): string => {
  const text = formatGramsFromMg(BigInt(mg));
  return text.includes('٫') ? text.replace(/۰+$/, '').replace(/٫$/, '') : text;
};

/** Tehran weekday of an instant, as a WEEKDAY_CODES entry. */
function tehranWeekday(iso: string): Weekday {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', weekday: 'short' }).format(new Date(iso)).toLowerCase();
  return (WEEKDAY_CODES as readonly string[]).includes(name) ? (name as Weekday) : 'sat';
}

/** The board's status line: "از ۹:۰۰ · بسته می‌شود ساعت ۲۲:۰۰ · ۲ ساعت و ۱ دقیقه مانده". */
function statusLine(view: StaffMarketView): string {
  const s = view.status;
  if (!s.open) return s.nextOpenAt ? fillMessage(t('admin.market.reopensLine'), { when: when(s.nextOpenAt) }) : '';
  if (!s.closesAt) return '';
  const close = formatTehranJalali(new Date(s.closesAt), 'HH:mm');
  const today = view.tradingHours.weekly.find((d) => d.day === tehranWeekday(s.now));
  const session = today?.sessions.find((x) => toPersianDigits(x.close) === close);
  const left = Math.max(0, Math.ceil((Date.parse(s.closesAt) - Date.parse(s.now)) / 60_000));
  const leftText =
    left >= 60
      ? fillMessage(t('admin.market.leftHm'), { h: toPersianDigits(Math.floor(left / 60)), m: toPersianDigits(left % 60) })
      : fillMessage(t('admin.market.leftM'), { m: toPersianDigits(left) });
  return [
    session ? fillMessage(t('admin.market.openSince'), { time: hm(session.open) }) : null,
    fillMessage(t('admin.market.closesLine'), { time: hm(close) }),
    leftText,
  ]
    .filter(Boolean)
    .join(' · ');
}

function StatusBanner({ view, onPreview }: { view: StaffMarketView; onPreview: () => void }) {
  const s = view.status;
  const globalKilled = view.kills.some((k) => k.scope === 'GLOBAL');
  const [confirming, setConfirming] = useState(false);
  const action = useStaffAction(INVALIDATE);
  async function toggleAll() {
    const ok = await action.run('/v1/staff/market', { kill: { scope: 'GLOBAL', enabled: !globalKilled } }, 'PATCH');
    if (ok) setConfirming(false);
  }
  const label = globalKilled ? t('admin.market.resumeAll') : t('admin.market.stopAll');
  return (
    <section className="adm-mk-status" aria-label={t('admin.market.status')}>
      <div className="adm-mk-status__main">
        <span className={`adm-mk-status__icon${s.open ? '' : ' adm-mk-status__icon--closed'}`} aria-hidden="true">
          <I.MarketIcon size={24} />
        </span>
        <div className="adm-mk-status__text">
          <span className="adm-mk-status__title">{globalKilled ? t('admin.market.globalKill') : s.open ? t('market.open') : t('market.closed')}</span>
          <span className="adm-mk-status__sub">{statusLine(view)}</span>
        </div>
      </div>
      <div className="adm-actions">
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onPreview}>
          <I.EyeIcon />
          <span>{t('admin.market.previewClosed')}</span>
        </button>
        <button type="button" className={`adm-btn ${globalKilled ? 'adm-btn--primary' : 'adm-btn--danger'}`} onClick={() => setConfirming(true)}>
          <I.PowerIcon />
          <span>{label}</span>
        </button>
      </div>
      {confirming ? (
        <Dialog
          isOpen
          onOpenChange={(open) => (open ? undefined : setConfirming(false))}
          role="alertdialog"
          className="adm-dlg"
          title={label}
          footer={
            <>
              <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className={`adm-btn ${globalKilled ? 'adm-btn--primary' : 'adm-btn--danger'}`} disabled={action.busy} onClick={() => void toggleAll()}>
                {label}
              </button>
            </>
          }
        >
          <div className="adm-dlg__body">
            <p className="adm-dlg__text">{globalKilled ? t('admin.market.resumeAllHint') : t('admin.market.stopAllHint')}</p>
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}

function KillSwitch({ instrument, side, paused, onChanged }: { instrument: InstrumentCode; side: TradeSide; paused: boolean; onChanged: () => void }) {
  const action = useStaffAction(INVALIDATE);
  const asset = t(`instrument.${instrument}` as const);
  async function toggle() {
    const ok = await action.run('/v1/staff/market', { kill: { scope: 'INSTRUMENT_SIDE', instrument, side, enabled: !paused } }, 'PATCH');
    if (ok) onChanged();
  }
  return (
    <span className="adm-mk-kill">
      <label className="adm-switch">
        <input
          type="checkbox"
          role="switch"
          className="adm-switch__input"
          aria-label={`${side === 'BUY' ? t('trade.buy') : t('trade.sell')} ${asset}`}
          checked={!paused}
          disabled={action.busy}
          onChange={() => void toggle()}
        />
        <span className="adm-switch__track" aria-hidden="true">
          <span className="adm-switch__knob" />
        </span>
      </label>
      <StatusDot tone={paused ? 'danger' : 'success'}>{paused ? t('admin.market.paused') : t('admin.market.active')}</StatusDot>
      {action.error ? <span className="adm-error-text">{action.error}</span> : null}
    </span>
  );
}

function KillsCard({ view, onChanged }: { view: StaffMarketView; onChanged: () => void }) {
  const paused = (i: InstrumentCode, s: TradeSide) => view.status.disabledSides.some((d) => d.instrument === i && d.side === s);
  return (
    <AdmCard titleId="ks-t" title={t('admin.market.killsTitle')} caption={t('admin.market.killsCaption')} flushTable>
      <div className="adm-hscroll">
        <table className="adm-tbl" aria-label={t('admin.market.kills')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.market.asset')}</th>
              <th scope="col">{t('admin.market.customerBuy')}</th>
              <th scope="col">{t('admin.market.customerSell')}</th>
            </tr>
          </thead>
          <tbody>
            {INSTRUMENT_CODES.map((i) => (
              <tr key={i}>
                <td>
                  <span className="adm-mk-asset">{t(`instrument.${i}` as const)}</span>
                </td>
                {TRADE_SIDES.map((s) => (
                  <td key={s}>
                    <KillSwitch instrument={i} side={s} paused={paused(i, s)} onChanged={onChanged} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="adm-caption adm-mk-foot">{t('admin.market.killsHint')}</p>
    </AdmCard>
  );
}

/** Consecutive weekdays with the same sessions, as the board groups them ("شنبه تا چهارشنبه"). */
function groupWeek(weekly: StaffMarketView['tradingHours']['weekly']): Array<{ days: Weekday[]; sessions: Session[] }> {
  const groups: Array<{ days: Weekday[]; sessions: Session[]; key: string }> = [];
  for (const code of WEEKDAY_CODES) {
    const sessions = weekly.find((d) => d.day === code)?.sessions ?? [];
    const key = JSON.stringify(sessions);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.days.push(code);
    else groups.push({ days: [code], sessions, key });
  }
  return groups;
}

function ruleText(sessions: Session[]): string | null {
  const parts = sessions.flatMap((s) => [
    s.extraSpreadPpm ? fillMessage(t('admin.market.spreadRule'), { pct: formatPpmPercent(s.extraSpreadPpm) }) : null,
    s.orderCapMg ? fillMessage(t('admin.market.capRule'), { qty: grams(s.orderCapMg) }) : null,
  ]);
  const text = parts.filter(Boolean).join(' · ');
  return text === '' ? null : text;
}

function WeeklyCard({ view }: { view: StaffMarketView }) {
  return (
    <AdmCard titleId="sc-t" title={t('admin.market.weeklyTitle')} flushTable>
      <div className="adm-hscroll">
        <table className="adm-tbl" aria-label={t('admin.market.weekly')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.market.day')}</th>
              <th scope="col">{t('admin.market.hours')}</th>
              <th scope="col">{t('admin.market.rule')}</th>
            </tr>
          </thead>
          <tbody>
            {groupWeek(view.tradingHours.weekly).map((g) => {
              const first = t(`weekday.${g.days[0]!}` as const);
              const days = g.days.length === 1 ? first : range(first, t(`weekday.${g.days[g.days.length - 1]!}` as const));
              const rule = ruleText(g.sessions);
              return (
                <tr key={g.days.join()}>
                  <td>{days}</td>
                  <td>{g.sessions.length === 0 ? '—' : g.sessions.map((s) => range(hm(s.open), hm(s.close))).join('، ')}</td>
                  <td>
                    {g.sessions.length === 0 ? (
                      <StatusDot tone="neutral">{t('admin.market.closedTag')}</StatusDot>
                    ) : rule ? (
                      rule
                    ) : (
                      <span className="adm-mk-muted">{t('admin.market.normal')}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdmCard>
  );
}

function specialSub(d: SpecialDayView): string {
  const parts = [
    d.kind === 'HOLIDAY' || !d.openTime || !d.closeTime ? t('admin.market.allDay') : range(hm(d.openTime), hm(d.closeTime)),
    d.extraSpreadPpm ? fillMessage(t('admin.market.spreadRule'), { pct: formatPpmPercent(d.extraSpreadPpm) }) : null,
    d.orderCapMg ? fillMessage(t('admin.market.dayCapRule'), { qty: grams(d.orderCapMg) }) : null,
  ];
  return parts.filter(Boolean).join(' · ');
}

function SpecialDaysCard({ view, onChanged }: { view: StaffMarketView; onChanged: (message: string) => void }) {
  const remove = useStaffAction(INVALIDATE);
  const [adding, setAdding] = useState(false);
  return (
    <AdmCard
      titleId="sp-t"
      title={t('admin.market.specialDays')}
      actions={
        <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => setAdding(true)}>
          <I.CalendarIcon />
          <span>{t('admin.market.addDay')}</span>
        </button>
      }
    >
      <div className="adm-card__body adm-card__body--flush">
        {view.specialDays.map((d) => {
          const date = formatTehranJalali(new Date(`${d.day}T12:00:00Z`), 'd MMMM');
          return (
            <div key={d.id} className="adm-mk-row">
              <div className="adm-mk-row__text">
                <span className="adm-mk-row__title">{d.messageFa ? `${date} · ${d.messageFa}` : date}</span>
                <p className="adm-mk-row__sub">{specialSub(d)}</p>
              </div>
              <div className="adm-mk-row__end">
                <span className={`adm-tag${d.kind === 'HOLIDAY' ? '' : ' adm-tag--warning'}`}>{d.kind === 'HOLIDAY' ? t('admin.market.closedTag') : t('admin.market.shortTag')}</span>
                <button
                  type="button"
                  className="adm-iconbtn"
                  aria-label={fillMessage(t('admin.market.deleteDay'), { day: date })}
                  title={fillMessage(t('admin.market.deleteDay'), { day: date })}
                  disabled={remove.busy}
                  onClick={() =>
                    void remove.run(`/v1/staff/market/special-days/${d.id}`, {}, 'DELETE').then((ok) => {
                      if (ok) onChanged(t('admin.market.saved'));
                    })
                  }
                >
                  <I.CloseIcon />
                </button>
              </div>
            </div>
          );
        })}
        <div className="adm-mk-row">
          <div className="adm-mk-row__text">
            <span className="adm-mk-row__title">{t('admin.market.officialHolidays')}</span>
            <p className="adm-mk-row__sub">{t('admin.market.officialHolidaysHint')}</p>
          </div>
          <div className="adm-mk-row__end">
            <label className="adm-switch">
              <input
                type="checkbox"
                role="switch"
                className="adm-switch__input"
                aria-label={t('admin.market.officialHolidays')}
                checked={view.tradingHours.closedOnOfficialHolidays}
                readOnly
                disabled
              />
              <span className="adm-switch__track" aria-hidden="true">
                <span className="adm-switch__knob" />
              </span>
            </label>
          </div>
        </div>
        {remove.error ? <Alert tone="danger" title={remove.error} /> : null}
      </div>
      {adding ? (
        <AddDayDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged(t('admin.market.saved'));
          }}
        />
      ) : null}
    </AdmCard>
  );
}

function AddDayDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const save = useStaffAction(INVALIDATE);
  const [day, setDay] = useState('');
  const [holiday, setHoliday] = useState(true);
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const [cap, setCap] = useState('');
  const [message, setMessage] = useState('');
  const dayOk = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day);
  const hoursOk = holiday || (/^[0-9]{2}:[0-9]{2}$/.test(open) && /^[0-9]{2}:[0-9]{2}$/.test(close) && open < close);
  const capOk = holiday || cap === '' || /^[1-9][0-9]{0,12}$/.test(cap);
  async function submit() {
    const body = {
      day,
      kind: holiday ? 'HOLIDAY' : 'SPECIAL',
      ...(holiday ? {} : { openTime: open, closeTime: close, ...(cap ? { orderCapMg: cap } : {}) }),
      ...(message.trim() ? { messageFa: message.trim() } : {}),
    };
    if (await save.run('/v1/staff/market/special-days', body)) onSaved();
  }
  const field = (id: string, label: string, value: string, set: (v: string) => void, placeholder?: string, ltr = true) => (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {label}
      </label>
      <span className="adm-inp">
        <input id={id} value={value} placeholder={placeholder} dir={ltr ? 'ltr' : undefined} onChange={(e) => set(e.target.value)} />
      </span>
    </div>
  );
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={t('admin.market.addSpecialDay')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={!dayOk || !hoursOk || !capOk || save.busy} onClick={() => void submit()}>
            {t('admin.market.addDay')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        {field('sd-day', t('admin.market.dayGregorian'), day, setDay, '2026-11-30')}
        <div role="radiogroup" aria-label={t('admin.market.kind')} className="adm-reasons">
          <label className="adm-reason">
            <input type="radio" name="sd-kind" checked={holiday} onChange={() => setHoliday(true)} />
            <span>{t('admin.market.holiday')}</span>
          </label>
          <label className="adm-reason">
            <input type="radio" name="sd-kind" checked={!holiday} onChange={() => setHoliday(false)} />
            <span>{t('admin.market.shortHours')}</span>
          </label>
        </div>
        {holiday ? null : (
          <div className="adm-mk-grid">
            {field('sd-open', t('admin.market.openTime'), open, setOpen, '09:00')}
            {field('sd-close', t('admin.market.closeTime'), close, setClose, '14:00')}
            {field('sd-cap', t('admin.market.capMg'), cap, setCap, '100000')}
          </div>
        )}
        {field('sd-msg', t('admin.market.messageText'), message, setMessage, undefined, false)}
        {save.error ? <Alert tone="danger" title={save.error} /> : null}
      </div>
    </Dialog>
  );
}

function ClosedMessageCard({ view, onSaved }: { view: StaffMarketView; onSaved: () => void }) {
  const [message, setMessage] = useState(view.closedMessageFa);
  const action = useStaffAction(INVALIDATE);
  const trimmed = message.trim();
  const dirty = trimmed !== '' && trimmed !== view.closedMessageFa;
  async function save() {
    if (await action.run('/v1/staff/market', { closedMessageFa: trimmed }, 'PATCH')) onSaved();
  }
  return (
    <AdmCard titleId="mg-t" title={t('admin.market.closedMessage')}>
      <div className="adm-card__body">
        <div className="adm-field">
          <label htmlFor="cmsg" className="adm-field__label">
            {t('admin.market.messageText')}
          </label>
          <span className="adm-inp">
            <input id="cmsg" value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} />
          </span>
        </div>
        <div className="adm-mk-note">
          <I.MarketIcon size={18} />
          <span>{t('admin.market.messageHint')}</span>
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
        {dirty ? (
          <button type="button" className="adm-btn adm-btn--primary adm-mk-save" disabled={action.busy} onClick={() => void save()}>
            {t('admin.save')}
          </button>
        ) : null}
      </div>
    </AdmCard>
  );
}

function PreviewDialog({ view, onClose }: { view: StaffMarketView; onClose: () => void }) {
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={t('admin.market.previewTitle')}
      footer={
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
          {t('admin.close')}
        </button>
      }
    >
      <div className="adm-dlg__body">
        <div className="adm-mk-preview">
          <span className="adm-mk-preview__title">{t('market.closed')}</span>
          <span className="adm-mk-preview__msg">{view.closedMessageFa}</span>
          {view.status.nextOpenAt ? <span className="adm-mk-preview__sub">{fillMessage(t('admin.market.reopensLine'), { when: when(view.status.nextOpenAt) })}</span> : null}
        </div>
      </div>
    </Dialog>
  );
}

/** AdminMarket: live status, the global and per-side kill switches, weekly hours, special days and the closed message. */
export function MarketPage() {
  const q = useStaffQuery<{ market: StaffMarketView }>([...INVALIDATE], '/v1/staff/market', { refetchIntervalMs: 30_000 });
  const flash = useFlash();
  const [previewing, setPreviewing] = useState(false);
  const view = q.data?.market;
  return (
    <>
      <AdmPageHead title={t('admin.market')} subtitle={t('admin.market.subtitle')} />
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !view ? (
        <LoadError error={q.error} />
      ) : (
        <>
          <StatusBanner view={view} onPreview={() => setPreviewing(true)} />
          <div className="adm-split">
            <div className="adm-stack">
              <KillsCard view={view} onChanged={() => flash.show(t('admin.market.saved'))} />
              <WeeklyCard view={view} />
              <SpecialDaysCard view={view} onChanged={flash.show} />
            </div>
            <div className="adm-stack">
              <ClosedMessageCard key={view.closedMessageFa} view={view} onSaved={() => flash.show(t('admin.market.saved'))} />
            </div>
          </div>
          {previewing ? <PreviewDialog view={view} onClose={() => setPreviewing(false)} /> : null}
        </>
      )}
      <Flash message={flash.message} />
    </>
  );
}
