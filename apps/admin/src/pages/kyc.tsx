import type { KycCheckOutcome, KycDocumentKind, StaffKycIdentity, StaffKycQueue, StaffKycRequestRow } from '@sharghi/contracts';
import { fillMessage, formatDayLabel, formatJalaliDay, formatMaskedMobile, formatTehranJalali, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { staffBlob, useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, Flash, LoadError, TableSkeleton, initials, tailMask, useFlash } from './common.js';
import { capText } from './deposits.js';
import { Glance, OrderCard } from './orders.js';

const KEY = ['staff-kyc'] as const;
const LEVELS = ['L1', 'L2', 'L3'] as const;

const clock = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
const when = (iso: string): string => `${formatDayLabel(new Date(iso))} ${clock(iso)}`;
const nameOf = (r: StaffKycRequestRow): string => r.name ?? formatMaskedMobile(r.mobileMasked);
const levelDigit = (level: string): string => toPersianDigits(level.slice(1));

/** "۸ ساعت": how long ago, in the largest whole unit. */
function age(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 60) return fillMessage(t('admin.kyc.age.minutes'), { n: toPersianDigits(minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return fillMessage(t('admin.kyc.age.hours'), { n: toPersianDigits(hours) });
  return fillMessage(t('admin.kyc.age.days'), { n: toPersianDigits(Math.floor(hours / 24)) });
}

/** The one chip in the queue: what sent the request to a person. */
function flagOf(r: StaffKycRequestRow): { tone: 'neutral' | 'warning' | 'danger'; label: string } {
  const c = r.checks;
  if (r.level === 'L3') {
    return r.documents.length >= 2 ? { tone: 'neutral', label: t('admin.kyc.flag.docs') } : { tone: 'warning', label: t('admin.kyc.flag.docsMissing') };
  }
  if (r.level === 'L2') {
    if (c.bank === 'mismatch') return { tone: 'danger', label: t('admin.kyc.flag.bankMismatch') };
    if (c.bank === 'unknown') return { tone: 'warning', label: t('admin.kyc.flag.unknown') };
    return { tone: 'neutral', label: t('admin.kyc.flag.bank') };
  }
  if (c.mobile === 'mismatch') return { tone: 'danger', label: t('admin.kyc.flag.mobile') };
  if (c.registry === 'mismatch') return { tone: 'danger', label: t('admin.kyc.flag.registry') };
  if (c.mobile === 'unknown' || c.registry === 'unknown') return { tone: 'warning', label: t('admin.kyc.flag.unknown') };
  return { tone: 'neutral', label: t('admin.kyc.flag.manual') };
}

/** The boards' account line: "IR•• •••• ۳۳۱۹" for a sheba, "•••• ۴۲۱۸" for a card; never more than the server's mask. */
function accountTail(bank: NonNullable<StaffKycRequestRow['bank']>): string {
  const tail = tailMask(bank.masked);
  return bank.kind === 'IBAN' && tail !== '—' ? `IR•• ${tail}` : tail;
}

export function KycReviewPage() {
  const [picked, setPicked] = useState<string | null>(null);
  const list = useStaffQuery<StaffKycQueue>(KEY, '/v1/staff/kyc', { refetchIntervalMs: 30_000 });
  const flash = useFlash();
  const d = list.data;
  const rows = d?.requests ?? [];
  const current = rows.find((r) => r.id === picked) ?? rows[0] ?? null;

  return (
    <>
      <AdmPageHead title={t('admin.kyc')} subtitle={t('admin.kyc.subtitle')} />
      {d ? <KycCards d={d} /> : null}
      <div className="adm-kyc">
        <div className="adm-stack">
          <section className="adm-card adm-card--sunken" aria-labelledby="kq-t">
            <div className="adm-card__head adm-card__head--table">
              <div className="adm-card__titles">
                <h2 id="kq-t" className="adm-card__title">
                  {t('admin.kyc.pending')}
                </h2>
              </div>
              {d && d.kpis.oldestPendingAt ? (
                <div className="adm-actions">
                  <span className="adm-desk__count">
                    {fillMessage(t('admin.kyc.queueCount'), { n: toPersianDigits(d.kpis.pending), age: age(d.kpis.oldestPendingAt) })}
                  </span>
                </div>
              ) : null}
            </div>
            <div className="adm-dq">
              {list.isPending ? (
                <TableSkeleton />
              ) : list.isError || !d ? (
                <LoadError error={list.error} />
              ) : rows.length === 0 ? (
                <p className="adm-empty">{t('admin.kyc.empty')}</p>
              ) : (
                rows.map((r) => <QueueItem key={r.id} r={r} on={current?.id === r.id} onPick={() => setPicked(r.id)} />)
              )}
            </div>
          </section>
          {d ? <LevelsCard tiers={d.tiers} /> : null}
        </div>
        <div className="adm-stack">
          {current ? <ReviewPanel key={current.id} r={current} onFlash={flash.show} /> : d && rows.length > 0 ? <p className="adm-empty adm-card adm-card__body">{t('admin.kyc.pick')}</p> : null}
        </div>
      </div>
      <Flash message={flash.message} />
    </>
  );
}

function KycCards({ d }: { d: StaffKycQueue }) {
  const k = d.kpis;
  const minutes = k.avgReviewSeconds === null ? null : Math.max(1, Math.round(k.avgReviewSeconds / 60));
  return (
    <div className="adm-ocards">
      <OrderCard
        label={t('admin.kyc.pending')}
        value={toPersianDigits(k.pending)}
        hint={k.oldestPendingAt ? fillMessage(t('admin.kyc.kpi.oldest'), { age: age(k.oldestPendingAt) }) : t('admin.kyc.kpi.empty')}
      />
      <OrderCard
        label={t('admin.kyc.kpi.approvedToday')}
        value={toPersianDigits(k.approvedTodayAuto + k.approvedTodayManual)}
        hint={fillMessage(t('admin.kyc.kpi.split'), { auto: toPersianDigits(k.approvedTodayAuto), manual: toPersianDigits(k.approvedTodayManual) })}
      />
      <OrderCard
        label={t('admin.kyc.kpi.rejectedToday')}
        value={toPersianDigits(k.rejectedToday)}
        hint={k.topRejectReasonToday ? fillMessage(t('admin.kyc.kpi.topReason'), { reason: k.topRejectReasonToday }) : t('admin.kyc.kpi.noReject')}
      />
      <OrderCard
        label={t('admin.kyc.kpi.avg')}
        value={minutes === null ? '—' : toPersianDigits(minutes)}
        {...(minutes === null ? {} : { unit: t('admin.kyc.kpi.minutes') })}
        hint={t('admin.kyc.kpi.avgHint')}
      />
    </div>
  );
}

function QueueItem({ r, on, onPick }: { r: StaffKycRequestRow; on: boolean; onPick: () => void }) {
  const flag = flagOf(r);
  return (
    <button type="button" className="adm-dep__item adm-kyc__item" data-on={on ? '1' : '0'} aria-pressed={on} onClick={onPick}>
      <span className="adm-dep__who">
        <span className="adm-dep__avatar" aria-hidden="true">
          {initials(r.name)}
        </span>
        <span className="adm-dep__names">
          <span className="adm-dep__name">{nameOf(r)}</span>
          <span className="adm-dep__sub">
            {fillMessage(t('admin.kyc.step'), { from: levelDigit(r.customerLevel), to: levelDigit(r.level) })} · {when(r.createdAt)}
          </span>
        </span>
      </span>
      <span className="adm-dep__flag adm-o2">
        <span className={flag.tone === 'neutral' ? 'adm-tag' : `adm-tag adm-tag--${flag.tone}`}>{flag.label}</span>
      </span>
    </button>
  );
}

function LevelsCard({ tiers }: { tiers: StaffKycQueue['tiers'] }) {
  return (
    <AdmCard
      titleId="kl-t"
      title={t('admin.kyc.levels')}
      flushTable
      actions={
        <Link to="/settings" className="adm-btn adm-btn--ghost adm-btn--sm">
          {t('admin.kyc.levels.edit')}
        </Link>
      }
    >
      <table className="adm-tbl adm-kyc__tiers">
        <thead>
          <tr>
            <th scope="col">{t('admin.kyc.col.level')}</th>
            <th scope="col">{t('admin.kyc.col.rule')}</th>
            <th scope="col">{t('admin.kyc.col.buy')}</th>
            <th scope="col">{t('admin.kyc.col.withdraw')}</th>
          </tr>
        </thead>
        <tbody>
          {LEVELS.map((level) => {
            const tier = tiers[level];
            return (
              <tr key={level}>
                <td>{tDynamic(`level.${level}`)}</td>
                <td>{t(`admin.kyc.rule.${level}`)}</td>
                <td>{tier?.dailyBuyToman ? capText(tier.dailyBuyToman) : '—'}</td>
                <td>{tier?.dailyWithdrawalToman ? capText(tier.dailyWithdrawalToman) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </AdmCard>
  );
}

function KycCheck({ outcome, ok, bad, sub }: { outcome: KycCheckOutcome; ok: string; bad: string; sub: string }) {
  const tone = outcome === 'match' ? 'ok' : outcome === 'mismatch' ? 'bad' : 'wait';
  return (
    <div className="adm-od__check">
      <span className={`adm-dep__ci adm-dep__ci--${tone}`}>{tone === 'ok' ? <I.CheckCircleIcon /> : tone === 'bad' ? <I.AlertCircleIcon size={18} /> : <I.InfoIcon size={18} />}</span>
      <span className="adm-dep__ct">
        <span className="adm-od__check-text">{outcome === 'mismatch' ? bad : ok}</span>
        <span className="adm-caption">{sub}</span>
      </span>
    </div>
  );
}

function Checks({ r }: { r: StaffKycRequestRow }) {
  const c = r.checks;
  const inquiry = (o: KycCheckOutcome): string =>
    c.inquiredAt === null || o === 'pending' || o === 'none'
      ? t('admin.kyc.src.waiting')
      : fillMessage(t(o === 'unknown' ? 'admin.kyc.src.noAnswer' : 'admin.kyc.src.auto'), { time: clock(c.inquiredAt) });
  const bankSub =
    c.bank === 'none' || !r.bank
      ? t('admin.kyc.src.bankNone')
      : c.bankCheckedAt === null || c.bank === 'pending'
        ? t('admin.kyc.src.waiting')
        : fillMessage(t(c.bank === 'unknown' ? 'admin.kyc.src.noAnswer' : `admin.kyc.src.${r.bank.kind}`), { time: clock(c.bankCheckedAt) });
  return (
    <div className="adm-dep__checks">
      <KycCheck outcome={c.mobile} ok={t('admin.kyc.check.mobile')} bad={t('admin.kyc.check.mobileBad')} sub={inquiry(c.mobile)} />
      <KycCheck outcome={c.registry} ok={t('admin.kyc.check.registry')} bad={t('admin.kyc.check.registryBad')} sub={inquiry(c.registry)} />
      <KycCheck outcome={c.bank} ok={t(c.bank === 'none' ? 'admin.kyc.check.bankNone' : 'admin.kyc.check.bank')} bad={t('admin.kyc.check.bankBad')} sub={bankSub} />
    </div>
  );
}

type Decision = 'approve' | 'reject' | 'request-correction';

function ReviewPanel({ r, onFlash }: { r: StaffKycRequestRow; onFlash: (m: string) => void }) {
  const action = useStaffAction(KEY);
  const identity = useStaffQuery<StaffKycIdentity>(['staff-kyc-identity', r.id], `/v1/staff/kyc/${r.id}`);
  const [dialog, setDialog] = useState<Decision | null>(null);
  const [viewer, setViewer] = useState<{ url: string; kind: KycDocumentKind; video: boolean } | null>(null);
  const [docError, setDocError] = useState(false);
  useEffect(() => () => (viewer ? URL.revokeObjectURL(viewer.url) : undefined), [viewer]);
  const name = nameOf(r);
  const level = tDynamic(`level.${r.level}`);
  const birth = identity.data?.birthDate ? (formatJalaliDay(identity.data.birthDate) ?? toPersianDigits(identity.data.birthDate)) : '—';

  async function open(kind: KycDocumentKind) {
    setDocError(false);
    try {
      const blob = await staffBlob(`/v1/staff/kyc/${r.id}/documents/${kind}`);
      setViewer({ url: URL.createObjectURL(blob), kind, video: blob.type.startsWith('video/') });
    } catch {
      setDocError(true);
    }
  }

  async function decide(decision: Decision, reason?: string) {
    const res = await action.run(`/v1/staff/kyc/${r.id}/${decision}`, reason ? { reason } : {});
    if (res === null) return;
    setDialog(null);
    onFlash(t(decision === 'approve' ? 'admin.kyc.approved' : decision === 'reject' ? 'admin.kyc.rejected' : 'admin.kyc.correctionSent'));
  }

  return (
    <section className="adm-card adm-kyc__review" aria-labelledby="kr-t">
      <h2 id="kr-t" className="adm-card__title">
        {fillMessage(t('admin.kyc.reviewTitle'), { name, level })}
      </h2>
      <dl className="adm-glance">
        <Glance label={t('admin.kyc.f.nationalId')}>
          <span dir="ltr">{r.nationalIdMasked ? toPersianDigits(r.nationalIdMasked.replace(/\*/g, '•')) : '—'}</span>
        </Glance>
        <Glance label={t('admin.kyc.f.birthDate')}>{birth}</Glance>
        <Glance label={t('admin.kyc.f.mobile')}>
          <span dir="ltr">{formatMaskedMobile(r.mobileMasked)}</span>
        </Glance>
        <Glance label={t('admin.kyc.f.bank')}>
          {r.bank ? (
            <>
              {t(r.bank.kind === 'IBAN' ? 'admin.kyc.iban' : 'admin.kyc.card')} <span dir="ltr">{accountTail(r.bank)}</span>
            </>
          ) : (
            '—'
          )}
        </Glance>
        <Glance label={t('admin.kyc.f.holder')}>{r.bank?.holderName ?? '—'}</Glance>
      </dl>

      <span className="adm-dep__checks-title">{t('admin.kyc.checks')}</span>
      <Checks r={r} />

      {r.documents.length > 0 ? (
        <div className="adm-kyc__docs">
          {r.documents.map((doc) => (
            <figure key={doc.kind} className="adm-kyc__doc">
              <button type="button" className="adm-kyc__doc-btn" aria-label={fillMessage(t('admin.kyc.doc.open'), { doc: t(`admin.kyc.doc.${doc.kind}`) })} onClick={() => void open(doc.kind)}>
                {doc.kind === 'SELFIE_VIDEO' ? <I.EyeIcon size={32} /> : <I.KycIcon size={32} />}
              </button>
              <figcaption className="adm-caption">{t(`admin.kyc.doc.${doc.kind}`)}</figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      {docError ? <Alert tone="danger" title={t('common.error')} /> : null}

      {action.error && dialog === null ? <Alert tone="danger" title={action.error} /> : null}
      <div className="adm-kyc__acts">
        <button type="button" className="adm-btn adm-btn--danger-soft" disabled={action.busy} onClick={() => setDialog('reject')}>
          <I.CloseIcon size={18} />
          <span>{t('admin.kyc.reject')}</span>
        </button>
        <button type="button" className="adm-btn adm-btn--secondary" disabled={action.busy} onClick={() => setDialog('request-correction')}>
          <I.PencilIcon size={18} />
          <span>{t('admin.kyc.correction')}</span>
        </button>
        <button type="button" className="adm-btn adm-btn--primary" disabled={action.busy} onClick={() => setDialog('approve')}>
          <I.CheckIcon size={18} />
          <span>{fillMessage(t('admin.kyc.approveLevel'), { level })}</span>
        </button>
      </div>

      {dialog === 'approve' ? (
        <Dialog
          isOpen
          onOpenChange={(o) => (o ? undefined : setDialog(null))}
          role="alertdialog"
          className="adm-dlg"
          title={fillMessage(t('admin.kyc.approveTitle'), { level, name })}
          footer={
            <>
              <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setDialog(null)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="adm-btn adm-btn--primary" disabled={action.busy} onClick={() => void decide('approve')}>
                {fillMessage(t('admin.kyc.approveLevel'), { level })}
              </button>
            </>
          }
        >
          <div className="adm-dlg__body">
            <p className="adm-dlg__text">{fillMessage(t('admin.kyc.approveText'), { level })}</p>
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </div>
        </Dialog>
      ) : null}
      {dialog === 'reject' || dialog === 'request-correction' ? (
        <ReasonDialog
          id={r.id}
          title={fillMessage(t(dialog === 'reject' ? 'admin.kyc.rejectTitle' : 'admin.kyc.correctionTitle'), { name })}
          confirm={t(dialog === 'reject' ? 'admin.kyc.reject' : 'admin.kyc.correction')}
          danger={dialog === 'reject'}
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => void decide(dialog, reason)}
        />
      ) : null}
      {viewer ? (
        <Dialog isOpen onOpenChange={(o) => (o ? undefined : setViewer(null))} className="adm-dlg adm-dep__viewer" title={t(`admin.kyc.doc.${viewer.kind}`)}>
          <div className="adm-dep__imgbox">
            {viewer.video ? <video src={viewer.url} controls aria-label={t(`admin.kyc.doc.${viewer.kind}`)} /> : <img src={viewer.url} alt={t(`admin.kyc.doc.${viewer.kind}`)} />}
          </div>
          <div className="adm-dep__viewer-tools">
            <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setViewer(null)}>
              {t('admin.close')}
            </button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}

function ReasonDialog({
  id,
  title,
  confirm,
  danger,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  id: string;
  title: string;
  confirm: string;
  danger: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const text = reason.trim();
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={title}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className={`adm-btn ${danger ? 'adm-btn--danger' : 'adm-btn--primary'}`} disabled={busy || text === ''} onClick={() => onSubmit(text)}>
            {confirm}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <div className="adm-field">
          <label htmlFor={`kreason-${id}`} className="adm-field__label">
            {t('admin.kyc.reason')}
          </label>
          <textarea id={`kreason-${id}`} className="adm-textarea" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <span className="adm-caption">{t('admin.kyc.reasonHint')}</span>
        </div>
        {error ? <Alert tone="danger" title={error} /> : null}
      </div>
    </Dialog>
  );
}
