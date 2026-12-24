import {
  DEPOSIT_REJECT_REASONS,
  STAFF_DEPOSIT_GROUPS,
  type DepositRejectReasonCode,
  type StaffDepositGroup,
  type StaffDepositList,
  type StaffDepositRow,
} from '@sharghi/contracts';
import { fillMessage, formatDayLabel, formatTehranJalali, formatToman, t, tDynamic, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { staffBlob, useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useCan, useTwoPersonRequired } from '../two-person.js';
import { BankFileDialog, BankLineDialog } from './bank-check.js';
import { AdmPageHead, Flash, LoadError, TableSkeleton, initials, tailMask, toman, useFlash } from './common.js';
import { OrderCard } from './orders.js';

const KEY = ['staff-deposits'] as const;
const MILLION = 1_000_000n;

const tomanOf = (irr: string): string => `${toman(irr)} ${t('common.toman')}`;
const clock = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
const name = (d: StaffDepositRow): string => d.customerName ?? d.customerMobileMasked;

/** "امروز ۱۹:۴۱", or just "۱۹:۴۱" in the queue for today. */
function when(iso: string, short = false): string {
  const day = formatDayLabel(new Date(iso));
  return short && day === formatDayLabel(new Date()) ? clock(iso) : `${day} ${clock(iso)}`;
}

/** A Toman cap as the boards write it: "۳۰۰ میلیون" when it is a whole number of millions, else whole Toman. */
export function capText(capToman: string): string {
  const cap = BigInt(capToman);
  return cap % MILLION === 0n && cap > 0n
    ? fillMessage(t('admin.dep.capMillions'), { n: formatToman(cap / MILLION) })
    : `${formatToman(cap)} ${t('common.toman')}`;
}

const approvable = (d: StaffDepositRow): boolean =>
  (d.state === 'AWAITING_STATEMENT' || d.state === 'FIRST_APPROVED') && d.cardCheck === 'PASS' && d.statementCheck === 'MATCHED';
/** May be approved on staff's own word: the payer is right and the bank has not said anything else (P6-66). */
const waivable = (d: StaffDepositRow): boolean => open(d) && d.cardCheck === 'PASS' && (d.statementCheck === 'WAIVED' || (d.state === 'AWAITING_STATEMENT' && d.statementCheck === 'PENDING'));
const open = (d: StaffDepositRow): boolean => d.state !== 'APPROVED' && d.state !== 'REJECTED';
/** As the server's rule: more Rial than the cap in Toman × 10 needs a second approver. */
const aboveCap = (d: StaffDepositRow, capToman: string): boolean => BigInt(d.amountIrr) > BigInt(capToman) * 10n;

/** The chip under the amount in the queue (one, the most pressing). */
function flagOf(d: StaffDepositRow): { tone: 'warning' | 'danger' | 'neutral'; label: string } | null {
  if (d.state === 'REJECTED' && d.rejectReason) return { tone: 'danger', label: t(`admin.dep.reason.${d.rejectReason}`) };
  if (d.state === 'APPROVED' && d.statementCheck === 'WAIVED' && !d.statementRow) return { tone: 'neutral', label: t('admin.dep.flag.waived') };
  if (!open(d)) return null;
  if (d.state === 'FIRST_APPROVED') return { tone: 'neutral', label: t('admin.dep.flag.second') };
  if (d.statementCheck === 'AMOUNT_MISMATCH') return { tone: 'danger', label: t('admin.dep.flag.amountMismatch') };
  if (d.cardCheck === 'UNKNOWN') return { tone: 'warning', label: t('admin.dep.flag.cardUnknown') };
  if (d.cardCheck === 'PENDING') return { tone: 'neutral', label: t('admin.dep.flag.cardPending') };
  if (d.statementCheck === 'PENDING') return { tone: 'warning', label: t('admin.dep.flag.awaitingStatement') };
  return null;
}

export function DepositsPage() {
  const [group, setGroup] = useState<StaffDepositGroup>('pending');
  const [picked, setPicked] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const list = useStaffQuery<StaffDepositList>([...KEY, group], `/v1/staff/deposits?group=${group}`, { refetchIntervalMs: 15_000 });
  const flash = useFlash();
  const d = list.data;
  const rows = d?.deposits ?? [];
  const current = rows.find((r) => r.id === picked) ?? rows[0] ?? null;
  // stay on this receipt when a newer one arrives: the panel must not change customer under a hand check
  const currentId = current?.id ?? null;
  useEffect(() => {
    if (currentId !== null) setPicked(currentId);
  }, [currentId]);

  return (
    <>
      <AdmPageHead title={t('admin.deposits')} subtitle={t('admin.dep.subtitle')}>
        <div role="radiogroup" aria-label={t('admin.dep.filter')} className="adm-chips">
          {STAFF_DEPOSIT_GROUPS.map((g) => (
            <label key={g} className="adm-chip">
              <input
                type="radio"
                name="dpt"
                checked={group === g}
                onChange={() => {
                  setGroup(g);
                  setPicked(null);
                }}
              />
              <span>
                {t(`admin.dep.tab.${g}`)}
                {g === 'pending' && d ? (
                  <>
                    {' '}
                    <span className="adm-chip__count">{toPersianDigits(d.counts.pending)}</span>
                  </>
                ) : null}
              </span>
            </label>
          ))}
        </div>
        <button type="button" className="adm-btn adm-btn--primary" disabled={!d || d.receivingAccounts.length === 0} onClick={() => setUploading(true)}>
          <I.UploadIcon />
          <span>{t('admin.bank.upload')}</span>
        </button>
        <Link to="/settings" className="adm-btn adm-btn--secondary">
          <I.BankIcon />
          <span>{t('admin.dep.accounts')}</span>
        </Link>
      </AdmPageHead>

      {d ? <DepositCards d={d} /> : null}

      <div className="adm-dep">
        <section className="adm-card adm-card--sunken" aria-labelledby="dq-t">
          <div className="adm-card__head adm-card__head--table">
            <div className="adm-card__titles">
              <h2 id="dq-t" className="adm-card__title">
                {t(`admin.dep.queue.${group}`)}
              </h2>
            </div>
            {d ? (
              <div className="adm-actions">
                <span className="adm-desk__count">
                  {group === 'pending'
                    ? fillMessage(t('admin.dep.queueCount'), { n: toPersianDigits(d.kpis.pendingCount), amount: toman(d.kpis.pendingIrr) })
                    : fillMessage(t('admin.dep.queueCountOnly'), { n: toPersianDigits(d.counts[group]) })}
                </span>
              </div>
            ) : null}
          </div>
          {list.isPending ? (
            <div className="adm-dq">
              <TableSkeleton />
            </div>
          ) : list.isError || !d ? (
            <div className="adm-dq">
              <LoadError error={list.error} />
            </div>
          ) : (
            <div className="adm-dq">
              {rows.length === 0 ? <p className="adm-empty">{t('admin.dep.empty')}</p> : null}
              {rows.map((r) => (
                <QueueItem key={r.id} d={r} on={current?.id === r.id} onPick={() => setPicked(r.id)} />
              ))}
            </div>
          )}
        </section>
        <div className="adm-stack">
          {current && d ? (
            <ReviewPanel key={current.id} d={current} capToman={d.singleApproverCapToman} onFlash={flash.show} />
          ) : d && rows.length > 0 ? (
            <p className="adm-empty adm-card adm-card__body">{t('admin.dep.pick')}</p>
          ) : null}
        </div>
      </div>
      {uploading && d ? <BankFileDialog accounts={d.receivingAccounts} onClose={() => setUploading(false)} /> : null}
      <Flash message={flash.message} />
    </>
  );
}

function DepositCards({ d }: { d: StaffDepositList }) {
  const k = d.kpis;
  const minutes = k.avgReviewSeconds === null ? null : Math.max(1, Math.round(k.avgReviewSeconds / 60));
  return (
    <div className="adm-ocards">
      <OrderCard
        label={t('admin.dep.kpi.pending')}
        value={toPersianDigits(k.pendingCount)}
        unit={t('admin.dep.kpi.unit')}
        hint={fillMessage(t('admin.dep.amountLine'), { amount: toman(k.pendingIrr) })}
      />
      <OrderCard
        label={t('admin.dep.kpi.approvedToday')}
        value={toPersianDigits(k.approvedTodayCount)}
        unit={t('admin.dep.kpi.unit')}
        hint={fillMessage(t('admin.dep.amountLine'), { amount: toman(k.approvedTodayIrr) })}
      />
      <OrderCard
        label={t('admin.dep.kpi.avgReview')}
        value={minutes === null ? '—' : toPersianDigits(minutes)}
        {...(minutes === null ? {} : { unit: t('admin.dep.kpi.minutes') })}
        hint={t('admin.dep.kpi.avgHint')}
      />
      <OrderCard
        label={t('admin.dep.kpi.rejectedToday')}
        value={toPersianDigits(k.rejectedTodayCount)}
        hint={
          k.topRejectReasonToday
            ? fillMessage(t('admin.dep.kpi.topReason'), { reason: t(`admin.dep.reason.${k.topRejectReasonToday}`) })
            : t('admin.dep.kpi.noReject')
        }
      />
    </div>
  );
}

function QueueItem({ d, on, onPick }: { d: StaffDepositRow; on: boolean; onPick: () => void }) {
  const flag = flagOf(d);
  return (
    <button type="button" className="adm-dep__item" data-on={on ? '1' : '0'} aria-pressed={on} onClick={onPick}>
      <span className="adm-dep__who">
        <span className="adm-dep__avatar" aria-hidden="true">
          {initials(d.customerName)}
        </span>
        <span className="adm-dep__names">
          <span className="adm-dep__name">{name(d)}</span>
          <span className="adm-dep__sub">
            {t('admin.dep.word')} <bdi>{d.ref}</bdi> · {t('admin.dep.cardWord')} <span dir="ltr">{tailMask(d.sourceCardMasked)}</span>
          </span>
        </span>
      </span>
      <span className="adm-dep__amt">
        <span className="adm-dep__money">
          {toman(d.amountIrr)} <span className="adm-dep__unit">{t('common.toman')}</span>
        </span>
        <span className="adm-dep__flag adm-o2">{flag ? <span className={flag.tone === 'neutral' ? 'adm-tag' : `adm-tag adm-tag--${flag.tone}`}>{flag.label}</span> : null}</span>
      </span>
      <span className="adm-dep__time">{when(d.createdAt, true)}</span>
    </button>
  );
}

function DepCheck({ tone, title, sub }: { tone: 'ok' | 'bad' | 'wait'; title: string; sub: string }) {
  return (
    <div className="adm-od__check">
      <span className={`adm-dep__ci adm-dep__ci--${tone}`}>{tone === 'ok' ? <I.CheckCircleIcon /> : tone === 'bad' ? <I.AlertCircleIcon size={18} /> : <I.InfoIcon size={18} />}</span>
      <span className="adm-dep__ct">
        <span className="adm-od__check-text">{title}</span>
        <span className="adm-caption">{sub}</span>
      </span>
    </div>
  );
}

/** How the bank line was found: by a bank file, or on a colleague's word (then who). */
function foundLine(d: StaffDepositRow): { tone: 'ok' | 'wait'; title: string; sub: string } {
  const line = d.statementRow;
  if (!line) return { tone: 'ok', title: t('admin.dep.check.statementFound'), sub: t('admin.dep.check.auto') };
  const who = { name: d.bankLineByName ?? t('admin.dep.system'), time: when(line.occurredAt) };
  if (line.source === 'MANUAL' && !line.confirmedByFile) return { tone: 'ok', title: t('admin.bank.checkHand'), sub: fillMessage(t('admin.bank.checkHandSub'), who) };
  return { tone: 'ok', title: t('admin.dep.check.statementFound'), sub: d.bankLineByName ? fillMessage(t('admin.bank.checkLinkedSub'), who) : who.time };
}

/** Approved without a bank record: who answers for it, and the bank's line if it turned up later. */
function waivedLine(d: StaffDepositRow): { tone: 'ok' | 'wait'; title: string; sub: string } {
  const by = fillMessage(t('admin.dep.check.waivedSub'), { name: d.bankWaivedByName ?? '—' });
  return d.statementRow ? { tone: 'ok', title: t('admin.dep.check.waivedFound'), sub: by } : { tone: 'wait', title: t('admin.dep.check.waived'), sub: by };
}

function Checks({ d, capToman }: { d: StaffDepositRow; capToman: string }) {
  const required = useTwoPersonRequired();
  const card =
    d.cardCheck === 'PASS'
      ? { tone: 'ok' as const, title: t('admin.dep.check.cardPass') }
      : d.cardCheck === 'FAIL'
        ? { tone: 'bad' as const, title: t('admin.dep.check.cardFail') }
        : { tone: 'wait' as const, title: t(d.cardCheck === 'UNKNOWN' ? 'admin.dep.check.cardUnknown' : 'admin.dep.check.cardPending') };
  const statement =
    d.statementCheck === 'MATCHED'
      ? foundLine(d)
      : d.statementCheck === 'WAIVED'
        ? waivedLine(d)
        : d.statementCheck === 'AMOUNT_MISMATCH'
        ? { tone: 'bad' as const, title: t('admin.dep.check.statementMismatch'), sub: t('admin.dep.check.auto') }
        : { tone: 'wait' as const, title: t('admin.dep.check.statementPending'), sub: t('admin.dep.check.statementPendingSub') };
  const two = required && aboveCap(d, capToman);
  return (
    <div className="adm-dep__checks">
      <DepCheck tone={card.tone} title={card.title} sub={t('admin.dep.check.cardSub')} />
      <DepCheck tone={statement.tone} title={statement.title} sub={statement.sub} />
      <DepCheck tone="ok" title={t('admin.dep.check.tracking')} sub={t('admin.dep.check.auto')} />
      <DepCheck
        tone={two && d.state !== 'FIRST_APPROVED' && open(d) ? 'wait' : 'ok'}
        title={required ? fillMessage(t(two ? 'admin.dep.check.double' : 'admin.dep.check.single'), { cap: capText(capToman) }) : t('admin.dep.check.oneOff')}
        sub={d.firstApprovedByName ? fillMessage(t('admin.dep.check.firstBy'), { name: d.firstApprovedByName }) : t('admin.dep.check.twoSig')}
      />
    </div>
  );
}

function ReceiptLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="adm-dep__rline">
      <span className="adm-caption">{label}</span>
      <span className="adm-dep__rval">{children}</span>
    </div>
  );
}

function ReviewPanel({ d, capToman, onFlash }: { d: StaffDepositRow; capToman: string; onFlash: (m: string) => void }) {
  const action = useStaffAction(KEY);
  const required = useTwoPersonRequired();
  const canDecide = useCan('second_approval_money_price');
  const [dialog, setDialog] = useState<'approve' | 'waive' | 'reject' | 'bank' | null>(null);
  const [viewer, setViewer] = useState<{ url: string | null; turn: number } | null>(null);
  const [imgError, setImgError] = useState(false);
  useEffect(() => () => (viewer?.url ? URL.revokeObjectURL(viewer.url) : undefined), [viewer?.url]);

  async function image(): Promise<string | null> {
    if (viewer?.url) return viewer.url;
    setImgError(false);
    try {
      return URL.createObjectURL(await staffBlob(`/v1/staff/deposits/${d.id}/receipt`));
    } catch {
      setImgError(true);
      return null;
    }
  }
  async function zoom() {
    const url = await image();
    if (!url) return;
    setViewer({ url, turn: viewer?.turn ?? 0 });
    onFlash(t('admin.dep.receipt.opened'));
  }
  async function rotate() {
    const url = await image();
    if (!url) return;
    setViewer({ url, turn: ((viewer?.turn ?? 0) + 90) % 360 });
    onFlash(t('admin.dep.receipt.rotated'));
  }
  async function download() {
    const url = await image();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `receipt-${d.ref}`;
    a.click();
    if (!viewer) URL.revokeObjectURL(url);
    onFlash(t('admin.dep.receipt.downloaded'));
  }
  async function recheck() {
    if ((await action.run(`/v1/staff/deposits/${d.id}/recheck`)) !== null) onFlash(t('admin.dep.rechecked'));
  }
  // decided elsewhere, or the payer turned out to be someone else: nothing left to approve
  const closed = !open(d);
  useEffect(() => {
    if (closed) setDialog(null);
  }, [closed]);
  const two = required && aboveCap(d, capToman);
  const first = d.state === 'AWAITING_STATEMENT' && two;
  const canWaive = canDecide && waivable(d);
  // the second approval of a receipt the first person took without a bank record is the same decision
  const waiveAgain = d.statementCheck === 'WAIVED' && canWaive;
  const otherNumber = open(d) && d.statementRow !== null && d.statementRow.trackingNumber !== d.trackingNumber;

  return (
    <section className="adm-card adm-dep__review" aria-label={t('admin.dep.review')}>
      <div className="adm-dep__rhead">
        <div className="adm-dep__rtitle">
          <h2 className="adm-dep__rname">{name(d)}</h2>
          <span className="adm-caption">
            {t('admin.dep.word')} <bdi>{d.ref}</bdi> · {tDynamic(`level.${d.customerLevel}`)} · {t('admin.dep.verified')}
          </span>
        </div>
        <span className="adm-dep__ramount">
          {toman(d.amountIrr)} <span className="adm-dep__unit">{t('common.toman')}</span>
        </span>
      </div>

      <figure className="adm-dep__fig">
        <div className="adm-dep__paper-wrap">
          <div className="adm-dep__paper">
            <div className="adm-dep__paper-head">
              <I.CheckCircleIcon size={18} />
              <span>{t('admin.dep.receipt.title')}</span>
            </div>
            <ReceiptLine label={t('admin.dep.receipt.amount')}>{tomanOf(d.amountIrr)}</ReceiptLine>
            <ReceiptLine label={t('admin.dep.receipt.fromCard')}>
              <span dir="ltr">{tailMask(d.sourceCardMasked)}</span>
            </ReceiptLine>
            <ReceiptLine label={t('admin.dep.receipt.toAccount')}>
              {t('admin.dep.receipt.companyIban')} <span dir="ltr">{tailMask(d.receivingAccount.ibanMasked)}</span>
            </ReceiptLine>
            <ReceiptLine label={t('admin.dep.receipt.tracking')}>
              <bdi>{toPersianDigits(d.trackingNumber)}</bdi>
            </ReceiptLine>
            <ReceiptLine label={t('admin.dep.receipt.time')}>{when(d.paidAt)}</ReceiptLine>
          </div>
        </div>
        <figcaption className="adm-dep__figcap">
          <span className="adm-caption">{d.hasReceipt ? t('admin.dep.receipt.caption') : t('admin.dep.receipt.noImage')}</span>
          <span className="adm-dep__tools">
            <button type="button" className="adm-iconbtn" aria-label={t('admin.dep.receipt.zoom')} title={t('admin.dep.receipt.zoom')} disabled={!d.hasReceipt} onClick={() => void zoom()}>
              <I.ZoomIcon />
            </button>
            <button type="button" className="adm-iconbtn" aria-label={t('admin.dep.receipt.rotate')} title={t('admin.dep.receipt.rotate')} disabled={!d.hasReceipt} onClick={() => void rotate()}>
              <I.RotateIcon />
            </button>
            <button type="button" className="adm-iconbtn" aria-label={t('admin.dep.receipt.download')} title={t('admin.dep.receipt.download')} disabled={!d.hasReceipt} onClick={() => void download()}>
              <I.DownloadIcon size={18} />
            </button>
          </span>
        </figcaption>
        {imgError ? <Alert tone="danger" title={t('common.error')} /> : null}
      </figure>

      <div className="adm-dep__checks-head">
        <span className="adm-dep__checks-title">{t('admin.dep.checks')}</span>
        {open(d) && d.statementCheck !== 'WAIVED' && (d.cardCheck !== 'PASS' || d.statementCheck !== 'MATCHED') ? (
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={action.busy} onClick={() => void recheck()}>
            <I.RotateIcon size={16} />
            <span>{t('admin.dep.recheck')}</span>
          </button>
        ) : null}
      </div>
      <Checks d={d} capToman={capToman} />
      {d.state === 'AWAITING_STATEMENT' && d.statementCheck !== 'MATCHED' ? (
        <button type="button" className="adm-btn adm-btn--secondary" disabled={action.busy} onClick={() => setDialog('bank')}>
          <I.BankIcon />
          <span>{t('admin.bank.hand')}</span>
        </button>
      ) : null}
      {canWaive && !waiveAgain ? (
        <button type="button" className="adm-btn adm-btn--ghost" disabled={action.busy} onClick={() => setDialog('waive')}>
          <I.CheckIcon size={18} />
          <span>{t('admin.dep.waive')}</span>
        </button>
      ) : null}
      {d.possibleDuplicate ? (
        <Alert tone="warning" title={t('admin.bank.duplicate')}>
          {t('admin.bank.duplicateText')}
        </Alert>
      ) : null}
      {otherNumber ? (
        <Alert tone="warning" title={t('admin.bank.otherNumber')}>
          <bdi>{toPersianDigits(d.statementRow!.trackingNumber)}</bdi>
        </Alert>
      ) : null}

      {action.error && dialog === null ? <Alert tone="danger" title={action.error} /> : null}
      {open(d) ? (
        <div className="adm-dep__acts">
          <button type="button" className="adm-btn adm-btn--danger-soft adm-btn--lg" disabled={action.busy} onClick={() => setDialog('reject')}>
            <I.CloseIcon size={18} />
            <span>{t('admin.dep.reject')}</span>
          </button>
          <button type="button" className="adm-btn adm-btn--primary adm-btn--lg" disabled={action.busy || !(approvable(d) || waiveAgain)} onClick={() => setDialog(waiveAgain ? 'waive' : 'approve')}>
            <I.CheckIcon size={18} />
            <span>{t(first ? 'admin.dep.approveFirst' : d.state === 'FIRST_APPROVED' ? 'admin.dep.approveSecond' : 'admin.dep.approve')}</span>
          </button>
        </div>
      ) : (
        <p className="adm-dep__decided">
          {d.state === 'APPROVED'
            ? fillMessage(t('admin.dep.decidedApproved'), { name: d.approvedByName ?? t('admin.dep.system'), time: d.decidedAt ? when(d.decidedAt) : '—' })
            : fillMessage(t('admin.dep.decidedRejected'), { reason: d.rejectReason ? t(`admin.dep.reason.${d.rejectReason}`) : '—' })}
          {d.rejectNote ? <span className="adm-caption">{d.rejectNote}</span> : null}
        </p>
      )}

      {dialog === 'approve' && approvable(d) ? (
        <ApproveDialog
          d={d}
          first={first}
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const res = await action.run(`/v1/staff/deposits/${d.id}/approve`);
            if (res === null) return;
            setDialog(null);
            onFlash(t(res['secondApprovalRequired'] ? 'admin.dep.firstFlash' : 'admin.dep.approvedFlash'));
          }}
        />
      ) : null}
      {dialog === 'waive' && canWaive ? (
        <WaiveDialog
          d={d}
          first={first}
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const res = await action.run(`/v1/staff/deposits/${d.id}/approve`, { withoutBankRecord: true });
            if (res === null) return;
            setDialog(null);
            onFlash(t(res['secondApprovalRequired'] ? 'admin.dep.firstFlash' : 'admin.dep.approvedFlash'));
          }}
        />
      ) : null}
      {dialog === 'bank' ? (
        <BankLineDialog
          d={d}
          capText={two ? capText(capToman) : null}
          onClose={() => setDialog(null)}
          onDone={() => {
            // straight on to the approval, if the checks allow it
            setDialog('approve');
            onFlash(t('admin.bank.handFlash'));
          }}
        />
      ) : null}
      {dialog === 'reject' ? (
        <RejectDialog
          d={d}
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onSubmit={async (reason, note) => {
            const res = await action.run(`/v1/staff/deposits/${d.id}/reject`, note ? { reason, note } : { reason });
            if (res === null) return;
            setDialog(null);
            onFlash(t('admin.dep.rejectedFlash'));
          }}
        />
      ) : null}
      {viewer?.url ? (
        <Dialog isOpen onOpenChange={(o) => (o ? undefined : setViewer(null))} className="adm-dlg adm-dep__viewer" title={fillMessage(t('admin.dep.receipt.image'), { ref: d.ref })}>
          <div className="adm-dep__imgbox">
            <img src={viewer.url} alt={fillMessage(t('admin.dep.receipt.image'), { ref: d.ref })} style={{ transform: `rotate(${viewer.turn}deg)` }} />
          </div>
          <div className="adm-dep__viewer-tools">
            <button type="button" className="adm-btn adm-btn--secondary" onClick={() => void rotate()}>
              <I.RotateIcon />
              <span>{t('admin.dep.receipt.rotate')}</span>
            </button>
            <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setViewer(null)}>
              {t('admin.close')}
            </button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}

function ApproveDialog({ d, first, busy, error, onClose, onConfirm }: { d: StaffDepositRow; first: boolean; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => Promise<void> }) {
  const label = t(first ? 'admin.dep.approveFirst' : d.state === 'FIRST_APPROVED' ? 'admin.dep.approveSecond' : 'admin.dep.approve');
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={t(first ? 'admin.dep.confirmFirstTitle' : 'admin.dep.confirmTitle')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => void onConfirm()}>
            {label}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{fillMessage(t(first ? 'admin.dep.confirmFirstText' : 'admin.dep.confirmText'), { amount: toman(d.amountIrr), name: name(d) })}</p>
        {error ? <Alert tone="danger" title={error} /> : null}
      </div>
    </Dialog>
  );
}

/** Taking a receipt without the bank's word (P6-66): says so plainly, and asks for it to be said back. */
function WaiveDialog({ d, first, busy, error, onClose, onConfirm }: { d: StaffDepositRow; first: boolean; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [sure, setSure] = useState(false);
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={t('admin.dep.waive.title')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={busy || !sure} onClick={() => void onConfirm()}>
            {t('admin.dep.waive')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{fillMessage(t(first ? 'admin.dep.waive.firstText' : 'admin.dep.waive.text'), { amount: toman(d.amountIrr), name: name(d) })}</p>
        <div className="adm-dlg__info">
          <I.InfoIcon />
          <span>{t('admin.dep.waive.later')}</span>
        </div>
        {d.hasReceipt ? null : <Alert tone="warning" title={t('admin.dep.waive.noImage')} />}
        {d.possibleDuplicate ? (
          <Alert tone="warning" title={t('admin.bank.duplicate')}>
            {t('admin.bank.duplicateText')}
          </Alert>
        ) : null}
        <label className="adm-reason">
          <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
          <span>{t('admin.dep.waive.understood')}</span>
        </label>
        {error ? <Alert tone="danger" title={error.startsWith('BANK_LINE_MISMATCH') ? t('admin.err.BANK_LINE_MISMATCH') : error} /> : null}
      </div>
    </Dialog>
  );
}

function RejectDialog({
  d,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  d: StaffDepositRow;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (reason: DepositRejectReasonCode, note: string | null) => Promise<void>;
}) {
  const [reason, setReason] = useState<DepositRejectReasonCode>(d.statementCheck === 'AMOUNT_MISMATCH' ? 'AMOUNT_MISMATCH' : 'NOT_IN_STATEMENT');
  const [note, setNote] = useState('');
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={fillMessage(t('admin.dep.rejectTitle'), { ref: d.ref })}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--danger" disabled={busy} onClick={() => void onSubmit(reason, note.trim() || null)}>
            {t('admin.dep.reject')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.dep.rejectHint')}</p>
        <div role="radiogroup" aria-label={t('admin.dep.reason')} className="adm-reasons">
          {DEPOSIT_REJECT_REASONS.map((code) => (
            <label key={code} className="adm-reason">
              <input type="radio" name={`dreason-${d.id}`} value={code} checked={reason === code} onChange={() => setReason(code)} />
              <span>{t(`admin.dep.reason.${code}` as MessageKey)}</span>
            </label>
          ))}
        </div>
        <div className="adm-field">
          <label htmlFor={`dnote-${d.id}`} className="adm-field__label">
            {t('admin.desk.internalNote')}
          </label>
          <textarea id={`dnote-${d.id}`} className="adm-textarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {error ? <Alert tone="danger" title={error} /> : null}
      </div>
    </Dialog>
  );
}
