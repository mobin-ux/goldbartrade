import { INSTRUMENT_CODES, TRADE_SIDES, type InstrumentCode, type StaffMarketView, type TradeSide } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, TextField } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, when } from './common.js';

const INVALIDATE = ['staff-market'] as const;

function sideLabel(instrument: InstrumentCode, side: TradeSide): string {
  return `${side === 'BUY' ? t('admin.market.customerBuy') : t('admin.market.customerSell')} · ${t(`instrument.${instrument}` as const)}`;
}

function StatusPanel({ view }: { view: StaffMarketView }) {
  const action = useStaffAction(INVALIDATE);
  const s = view.status;
  const globalKilled = s.closedReason === 'GLOBAL_KILL';
  return (
    <div className="admin__panel">
      <header className="admin__page-head">
        <h2 className="sg-t-title">{t('admin.market.status')}</h2>
        <Badge tone={s.open ? 'success' : 'danger'}>{s.open ? t('market.open') : t('market.closed')}</Badge>
      </header>
      {globalKilled ? <Alert tone="danger" title={t('admin.market.globalKill')} /> : null}
      {s.open && s.closesAt ? <p className="sg-t-body">{t('admin.market.closesAt')} {when(s.closesAt)}</p> : null}
      {!s.open && s.nextOpenAt ? <p className="sg-t-body">{t('admin.market.reopensAt')}: {when(s.nextOpenAt)}</p> : null}
      {s.messageFa && !s.open ? <p className="sg-t-caption admin__muted">{s.messageFa}</p> : null}
      {s.extraSpreadPpm ? <p className="sg-t-caption">{t('admin.market.spread')} {formatPpmPercent(s.extraSpreadPpm)}</p> : null}
      {s.orderCapMg ? <p className="sg-t-caption">{t('admin.market.orderCap')} {formatGramsFromMg(BigInt(s.orderCapMg))} {t('unit.grams')}</p> : null}
      <ConfirmAction
        label={globalKilled ? t('admin.market.resumeAll') : t('admin.market.stopAll')}
        title={globalKilled ? t('admin.market.resumeAll') : t('admin.market.stopAll')}
        description={t('admin.market.killsHint')}
        variant={globalKilled ? 'primary' : 'danger-soft'}
        busy={action.busy}
        extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
        onConfirm={async () => (await action.run('/v1/staff/market', { kill: { scope: 'GLOBAL', enabled: !globalKilled } }, 'PATCH')) !== null}
      />
    </div>
  );
}

function KillCell({ instrument, side, paused }: { instrument: InstrumentCode; side: TradeSide; paused: boolean }) {
  const action = useStaffAction(INVALIDATE);
  return (
    <ConfirmAction
      label={paused ? t('admin.market.paused') : t('admin.market.active')}
      title={sideLabel(instrument, side)}
      description={t('admin.market.killsHint')}
      variant={paused ? 'danger-soft' : 'tonal'}
      busy={action.busy}
      extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
      onConfirm={async () =>
        (await action.run('/v1/staff/market', { kill: { scope: 'INSTRUMENT_SIDE', instrument, side, enabled: !paused } }, 'PATCH')) !== null
      }
    />
  );
}

function KillsPanel({ view }: { view: StaffMarketView }) {
  const paused = (i: InstrumentCode, s: TradeSide) => view.kills.some((k) => k.scope === 'INSTRUMENT_SIDE' && k.instrument === i && k.side === s);
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.market.kills')}</h2>
      <table className="admin__table">
        <thead>
          <tr>
            <th>{t('admin.market.asset')}</th>
            <th>{t('admin.market.customerBuy')}</th>
            <th>{t('admin.market.customerSell')}</th>
          </tr>
        </thead>
        <tbody>
          {INSTRUMENT_CODES.map((i) => (
            <tr key={i}>
              <td>{t(`instrument.${i}` as const)}</td>
              {TRADE_SIDES.map((s) => (
                <td key={s}><KillCell instrument={i} side={s} paused={paused(i, s)} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sg-t-caption admin__muted">{t('admin.market.killsHint')}</p>
    </div>
  );
}

function ClosedMessagePanel({ view }: { view: StaffMarketView }) {
  const [message, setMessage] = useState(view.closedMessageFa);
  const action = useStaffAction(INVALIDATE);
  const trimmed = message.trim();
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.market.closedMessage')}</h2>
      <TextField label={t('admin.market.messageText')} description={t('admin.market.messageHint')} value={message} onChange={setMessage} />
      <ConfirmAction
        label={t('admin.save')}
        title={t('admin.market.closedMessage')}
        description={trimmed}
        isDisabled={trimmed === '' || trimmed === view.closedMessageFa}
        busy={action.busy}
        extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
        onConfirm={async () => (await action.run('/v1/staff/market', { closedMessageFa: trimmed }, 'PATCH')) !== null}
      />
    </div>
  );
}

const hm = (v: string): string => toPersianDigits(v.replace(/^0/, ''));

function WeeklyPanel({ view }: { view: StaffMarketView }) {
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.market.weekly')}</h2>
      <table className="admin__table">
        <thead>
          <tr>
            <th>{t('admin.market.day')}</th>
            <th>{t('admin.market.hours')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {view.tradingHours.weekly.map((d) => (
            <tr key={d.day}>
              <td>{t(`weekday.${d.day}` as const)}</td>
              <td>{d.sessions.length === 0 ? t('admin.market.closedSession') : d.sessions.map((s) => `${hm(s.open)} ${t('common.to')} ${hm(s.close)}`).join('، ')}</td>
              <td>
                {d.sessions.map((s) => [
                  s.extraSpreadPpm ? `${t('admin.market.spread')} ${formatPpmPercent(s.extraSpreadPpm)}` : null,
                  s.orderCapMg ? `${t('admin.market.orderCap')} ${formatGramsFromMg(BigInt(s.orderCapMg))} ${t('unit.grams')}` : null,
                ].filter(Boolean).join(' · ')).join(' ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SpecialDaysPanel({ view }: { view: StaffMarketView }) {
  const save = useStaffAction(INVALIDATE);
  const remove = useStaffAction(INVALIDATE);
  const [day, setDay] = useState('');
  const [holiday, setHoliday] = useState(true);
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const [message, setMessage] = useState('');
  const dayOk = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day);
  const hoursOk = holiday || (/^[0-9]{2}:[0-9]{2}$/.test(open) && /^[0-9]{2}:[0-9]{2}$/.test(close) && open < close);
  const body = {
    day,
    kind: holiday ? 'HOLIDAY' : 'SPECIAL',
    ...(holiday ? {} : { openTime: open, closeTime: close }),
    ...(message.trim() ? { messageFa: message.trim() } : {}),
  };
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.market.specialDays')}</h2>
      <table className="admin__table">
        <tbody>
          {view.specialDays.map((d) => (
            <tr key={d.id}>
              <td className="sg-ltr">{toPersianDigits(d.day)}</td>
              <td>
                <Badge tone={d.kind === 'HOLIDAY' ? 'danger' : 'warning'}>{d.kind === 'HOLIDAY' ? t('admin.market.holiday') : t('admin.market.shortHours')}</Badge>
              </td>
              <td>{d.openTime && d.closeTime ? `${hm(d.openTime)} ${t('common.to')} ${hm(d.closeTime)}` : '—'}</td>
              <td>{d.messageFa ?? ''}</td>
              <td>
                <ConfirmAction
                  label={t('admin.delete')}
                  title={t('admin.delete')}
                  description={toPersianDigits(d.day)}
                  variant="danger-soft"
                  busy={remove.busy}
                  extra={remove.error ? <Alert tone="danger" title={remove.error} /> : undefined}
                  onConfirm={async () => (await remove.run(`/v1/staff/market/special-days/${d.id}`, {}, 'DELETE')) !== null}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {view.specialDays.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
      <details>
        <summary className="sg-t-body-strong">{t('admin.market.addSpecialDay')}</summary>
        <div className="admin__stack">
          <TextField label={t('admin.market.day')} placeholder="2026-11-30" value={day} onChange={setDay} inputDir="ltr" />
          <select className="admin__select" aria-label={t('admin.market.specialDays')} value={holiday ? 'HOLIDAY' : 'SPECIAL'} onChange={(e) => setHoliday(e.target.value === 'HOLIDAY')}>
            <option value="HOLIDAY">{t('admin.market.holiday')}</option>
            <option value="SPECIAL">{t('admin.market.shortHours')}</option>
          </select>
          {holiday ? null : (
            <>
              <TextField label={t('admin.market.hours')} placeholder="09:00" value={open} onChange={setOpen} inputDir="ltr" />
              <TextField label={t('admin.market.hours')} placeholder="14:00" value={close} onChange={setClose} inputDir="ltr" />
            </>
          )}
          <TextField label={t('admin.market.messageText')} value={message} onChange={setMessage} />
          <ConfirmAction
            label={t('admin.market.addSpecialDay')}
            title={t('admin.market.addSpecialDay')}
            description={`${toPersianDigits(day)} · ${holiday ? t('admin.market.holiday') : `${hm(open)} ${t('common.to')} ${hm(close)}`}`}
            isDisabled={!dayOk || !hoursOk}
            busy={save.busy}
            extra={save.error ? <Alert tone="danger" title={save.error} /> : undefined}
            onConfirm={async () => (await save.run('/v1/staff/market/special-days', body)) !== null}
          />
        </div>
      </details>
    </div>
  );
}

export function MarketPage() {
  const q = useStaffQuery<{ market: StaffMarketView }>(['staff-market'], '/v1/staff/market');
  const view = q.data?.market;
  return (
    <AdminPage title={t('admin.market')}>
      <p className="sg-t-body admin__muted">{t('admin.market.subtitle')}</p>
      {q.isPending ? <TableSkeleton /> : q.isError || !view ? <LoadError /> : (
        <div className="admin__grid">
          <StatusPanel view={view} />
          <KillsPanel view={view} />
          <ClosedMessagePanel key={view.closedMessageFa} view={view} />
          <WeeklyPanel view={view} />
          <SpecialDaysPanel view={view} />
        </div>
      )}
    </AdminPage>
  );
}
