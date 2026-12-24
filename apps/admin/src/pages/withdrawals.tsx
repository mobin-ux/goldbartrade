import { STAFF_WITHDRAWAL_GROUPS, type StaffWithdrawalGroup, type StaffWithdrawalList, type StaffWithdrawalRow } from '@sharghi/contracts';
import { fillMessage, formatDayLabel, formatMaskedAccount, formatMaskedMobile, formatTehranJalali, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useRuleText } from '../two-person.js';
import { saveCsv } from './csv.js';
import { capText } from './deposits.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, isForbidden, tailMask, toman, useFlash, type StatusDotTone } from './common.js';
import { Glance, OrderCard } from './orders.js';

const KEY = ['staff-withdrawals'] as const;

const when = (iso: string): string => `${formatDayLabel(new Date(iso))} ${formatTehranJalali(new Date(iso), 'HH:mm')}`;
const name = (w: StaffWithdrawalRow): string => w.customerName ?? formatMaskedMobile(w.customerMobileMasked);
const isOpen = (w: StaffWithdrawalRow): boolean => w.state === 'ON_HOLD' || w.state === 'READY' || w.state === 'SECOND_APPROVAL' || w.state === 'REQUESTED';

/** Can be paid now by whoever is signed in (the server still refuses the first approver as payer). */
export const payable = (w: StaffWithdrawalRow): boolean => (w.state === 'READY' && !w.needsSecondApproval) || w.state === 'SECOND_APPROVAL';

export function withdrawalStatus(w: StaffWithdrawalRow): { tone: StatusDotTone; label: string } {
  switch (w.state) {
    case 'REQUESTED':
      return { tone: 'neutral', label: t('admin.wd.st.requested') };
    case 'ON_HOLD':
      return { tone: 'danger', label: t('admin.wd.st.hold') };
    case 'READY':
      return w.needsSecondApproval ? { tone: 'warning', label: t('admin.wd.st.second') } : { tone: 'success', label: t('admin.wd.st.ready') };
    case 'SECOND_APPROVAL':
      return { tone: 'success', label: t('admin.wd.st.ready') };
    case 'PAID':
      return { tone: 'success', label: t('admin.wd.st.paid') };
    case 'RETURNED':
      return { tone: 'neutral', label: t('admin.wd.st.returned') };
    default:
      return { tone: 'neutral', label: t('admin.wd.st.cancelled') };
  }
}

/** The line under the name: why it is held, else that the IBAN is the customer's own. */
const subLine = (w: StaffWithdrawalRow): string => (w.state === 'ON_HOLD' && w.holdReason?.startsWith('NO_TRADE') ? t('admin.wd.holdManual') : t('admin.wd.ownIban'));

export function WithdrawalsPage() {
  const [group, setGroup] = useState<StaffWithdrawalGroup>('pending');
  const [q, setQ] = useState('');
  const search = useDeferredValue(q.trim());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const flash = useFlash();
  const path = `/v1/staff/withdrawals?group=${group}${search ? `&q=${encodeURIComponent(search)}` : ''}`;
  const list = useStaffQuery<StaffWithdrawalList>([...KEY, group, search], path, { refetchIntervalMs: 15_000 });
  const batch = useStaffAction(KEY);
  const d = list.data;
  const rows = d?.withdrawals ?? [];
  const picked = rows.filter((w) => selected.has(w.id) && payable(w));
  const pickedIrr = picked.reduce((s, w) => s + BigInt(w.amountIrr), 0n);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function makeBatch() {
    const res = await batch.run('/v1/staff/withdrawals/payout-batches', { withdrawalIds: picked.map((w) => w.id) });
    const id = (res?.['batch'] as { id?: string } | undefined)?.id;
    if (!id) return;
    try {
      await saveCsv(`/v1/staff/withdrawals/payout-batches/${id}/file`, `payout-${id.slice(-6)}.csv`);
      flash.show(t('admin.wd.batchDone'));
    } catch {
      flash.show(t('common.error'));
    }
  }

  const current = rows.find((w) => w.id === detail) ?? null;

  if (isForbidden(list.error)) {
    return (
      <>
        <AdmPageHead title={t('admin.withdrawals')} subtitle={t('admin.wd.subtitle')} />
        <LoadError error={list.error} />
      </>
    );
  }

  return (
    <>
      <AdmPageHead title={t('admin.withdrawals')} subtitle={t('admin.wd.subtitle')} />
      {d ? (
        <div className="adm-ocards">
          <OrderCard
            label={t('admin.wd.kpi.pending')}
            value={toPersianDigits(d.kpis.pendingCount)}
            unit={t('admin.wd.kpi.unit')}
            hint={fillMessage(t('admin.dep.amountLine'), { amount: toman(d.kpis.pendingIrr) })}
          />
          <OrderCard label={t('admin.wd.kpi.onHold')} value={toPersianDigits(d.kpis.onHoldCount)} unit={t('admin.wd.kpi.unit')} hint={t('admin.wd.kpi.onHoldHint')} />
          <OrderCard label={t('admin.wd.kpi.reserved')} value={toman(d.kpis.reservedIrr)} unit={t('common.toman')} hint={t('admin.wd.kpi.reservedHint')} />
        </div>
      ) : null}

      <div className="adm-wd">
        <section className="adm-card adm-card--list" aria-label={t('admin.wd.list')}>
          <div className="adm-ofilters">
            <div role="radiogroup" aria-label={t('admin.dep.filter')} className="adm-chips">
              {STAFF_WITHDRAWAL_GROUPS.map((g) => (
                <label key={g} className="adm-chip">
                  <input
                    type="radio"
                    name="wt"
                    checked={group === g}
                    onChange={() => {
                      setGroup(g);
                      setSelected(new Set());
                    }}
                  />
                  <span>
                    {t(`admin.wd.tab.${g}`)}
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
            <div className="adm-ofilters__tools">
              <label className="adm-osearch">
                <I.SearchIcon size={16} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.wd.search')} aria-label={t('admin.wd.search')} />
              </label>
            </div>
          </div>
          {list.isPending ? (
            <TableSkeleton />
          ) : list.isError || !d ? (
            <LoadError error={list.error} />
          ) : (
            <div className="adm-hscroll">
              <table className="adm-tbl adm-wd__tbl" aria-label={t('admin.wd.list')}>
                <thead>
                  <tr>
                    <th scope="col" className="adm-wd__sel" />
                    <th scope="col">{t('admin.wd.col.number')}</th>
                    <th scope="col">{t('admin.customer')}</th>
                    <th scope="col" className="adm-tbl__end">
                      {t('admin.wd.col.amount')}
                    </th>
                    <th scope="col" className="adm-o1">
                      {t('admin.withdraw.destIban')}
                    </th>
                    <th scope="col" className="adm-o2">
                      {t('admin.wd.col.due')}
                    </th>
                    <th scope="col">{t('admin.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((w) => {
                    const st = withdrawalStatus(w);
                    return (
                      <tr key={w.id} data-sel={selected.has(w.id) && payable(w) ? '1' : undefined}>
                        <td className="adm-wd__sel">
                          {payable(w) ? (
                            <label className="adm-cbx">
                              <input type="checkbox" checked={selected.has(w.id)} onChange={() => toggle(w.id)} aria-label={fillMessage(t('admin.wd.select'), { ref: w.ref })} />
                              <span className="adm-cbx__box" aria-hidden="true">
                                <I.CheckIcon size={14} />
                              </span>
                            </label>
                          ) : (
                            <span className="adm-cbx__gap" />
                          )}
                        </td>
                        <td>
                          <span className="adm-who">
                            <button type="button" className="adm-wd__ref" onClick={() => setDetail(w.id)}>
                              <bdi>{w.ref}</bdi>
                            </button>
                            <span className="adm-who__sub">{when(w.createdAt)}</span>
                          </span>
                        </td>
                        <td>
                          <span className="adm-who">
                            <Link to="/customers/$id" params={{ id: w.customerId }} className="adm-who__name adm-wd__name">
                              {name(w)}
                            </Link>
                            <span className="adm-who__sub">{subLine(w)}</span>
                          </span>
                        </td>
                        <td className="adm-tbl__end">
                          <span className="adm-tbl__strong">{toman(w.amountIrr)}</span>
                        </td>
                        <td className="adm-o1">
                          <span dir="ltr">{w.ibanMasked ? `IR•• ${tailMask(w.ibanMasked)}` : '—'}</span>
                        </td>
                        <td className="adm-o2">{w.state === 'ON_HOLD' && w.holdUntil ? when(w.holdUntil) : w.decidedAt && !isOpen(w) ? when(w.decidedAt) : '—'}</td>
                        <td>
                          <StatusDot tone={st.tone}>{st.label}</StatusDot>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length === 0 ? <p className="adm-empty adm-card__body">{t('admin.wd.empty')}</p> : null}
            </div>
          )}
          {group === 'pending' ? (
            <div className="adm-wd__foot">
              <span className="adm-wd__count">
                {picked.length > 0 ? fillMessage(t('admin.wd.selected'), { n: toPersianDigits(picked.length), amount: toman(pickedIrr.toString()) }) : t('admin.wd.noneSelected')}
              </span>
              <div className="adm-actions">
                <button type="button" className="adm-btn adm-btn--secondary" disabled={picked.length === 0 || batch.busy || picked.some((w) => w.payoutBatchId !== null)} onClick={() => void makeBatch()}>
                  <I.DownloadIcon size={18} />
                  <span>{t('admin.wd.batch')}</span>
                </button>
                <button type="button" className="adm-btn adm-btn--primary" disabled={picked.length === 0} onClick={() => setPaying(true)}>
                  <I.CheckIcon size={18} />
                  <span>{t('admin.wd.pay')}</span>
                </button>
              </div>
            </div>
          ) : null}
          {batch.error ? <Alert tone="danger" title={batch.error} /> : null}
        </section>

        <div className="adm-stack">{d ? <AccountCard d={d} /> : null}{d ? <RulesCard d={d} /> : null}</div>
      </div>

      {paying ? (
        <PayDialog
          rows={picked}
          onClose={() => setPaying(false)}
          onDone={() => {
            setPaying(false);
            setSelected(new Set());
            flash.show(t('admin.wd.paidFlash'));
          }}
        />
      ) : null}
      {current ? <DetailDialog w={current} onClose={() => setDetail(null)} onFlash={flash.show} /> : null}
      <Flash message={flash.message} />
    </>
  );
}

function AccountCard({ d }: { d: StaffWithdrawalList }) {
  const a = d.payoutAccount;
  return (
    <AdmCard titleId="ac-t" title={t('admin.wd.account')}>
      <div className="adm-card__body">
        {a ? (
          <dl className="adm-glance">
            <Glance label={t('admin.wd.account.source')}>
              {t('admin.wd.account.companyIban')} <span dir="ltr">{tailMask(a.ibanMasked)}</span>
            </Glance>
            <Glance label={t('admin.wd.account.balance')}>{`${toman(a.balanceIrr)} ${t('common.toman')}`}</Glance>
            <Glance label={t('admin.wd.account.paidToday')}>
              {fillMessage(t('admin.wd.account.paidTodayValue'), { n: toPersianDigits(d.kpis.paidTodayCount), amount: toman(d.kpis.paidTodayIrr) })}
            </Glance>
          </dl>
        ) : (
          <p className="adm-empty">{t('admin.wd.account.none')}</p>
        )}
      </div>
    </AdmCard>
  );
}

function RulesCard({ d }: { d: StaffWithdrawalList }) {
  const ruleText = useRuleText();
  const r = d.rules;
  const rule = (ok: boolean, text: string) => (
    <div className="adm-od__check" key={text}>
      <span className={ok ? 'adm-dep__ci adm-dep__ci--ok' : 'adm-dep__ci adm-dep__ci--wait'}>{ok ? <I.CheckCircleIcon /> : <I.WarningIcon size={18} />}</span>
      <span className="adm-od__check-text">{text}</span>
    </div>
  );
  return (
    <AdmCard
      titleId="wr-t"
      title={t('admin.wd.rules')}
      actions={
        <Link to="/settings" className="adm-btn adm-btn--ghost adm-btn--sm">
          <span>{t('admin.wd.edit')}</span>
        </Link>
      }
    >
      <div className="adm-card__body adm-wd__rules">
        {rule(true, t('admin.wd.rule.ownIban'))}
        {rule(true, fillMessage(ruleText('admin.wd.rule.second'), { cap: capText(r.singleApproverCapToman).replace(` ${t('common.toman')}`, '') }))}
        {r.noTradeRule === 'manual_review' ? rule(false, t('admin.wd.rule.manual')) : null}
        {r.noTradeRule === 'hold_24h' ? rule(false, fillMessage(t('admin.wd.rule.timed'), { h: toPersianDigits(r.noTradeHoldHours) })) : null}
      </div>
    </AdmCard>
  );
}

function PayDialog({ rows, onClose, onDone }: { rows: StaffWithdrawalRow[]; onClose: () => void; onDone: () => void }) {
  const action = useStaffAction(KEY);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const valid = rows.every((w) => done.has(w.id) || /^[A-Za-z0-9-]{4,64}$/.test((codes[w.id] ?? '').trim()));

  async function submit() {
    const paid = new Set(done);
    for (const w of rows) {
      if (paid.has(w.id)) continue;
      const res = await action.run(`/v1/staff/withdrawals/${w.id}/pay`, { trackingNumber: (codes[w.id] ?? '').trim() });
      if (res === null) {
        setDone(paid);
        return;
      }
      paid.add(w.id);
    }
    onDone();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={t('admin.wd.payTitle')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={!valid || action.busy} onClick={() => void submit()}>
            {t('admin.wd.pay')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.wd.payHint')}</p>
        {rows.map((w) => (
          <div key={w.id} className="adm-field">
            <label htmlFor={`trk-${w.id}`} className="adm-field__label">
              <bdi>{w.ref}</bdi> · {name(w)} · {toman(w.amountIrr)} {t('common.toman')} → <span dir="ltr">{w.ibanMasked ? formatMaskedAccount(w.ibanMasked) : '—'}</span>
            </label>
            <span className="adm-inp">
              <input
                id={`trk-${w.id}`}
                dir="ltr"
                placeholder={t('admin.wd.tracking')}
                disabled={done.has(w.id)}
                value={codes[w.id] ?? ''}
                onChange={(e) => setCodes((c) => ({ ...c, [w.id]: e.target.value }))}
              />
            </span>
          </div>
        ))}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

function DetailDialog({ w, onClose, onFlash }: { w: StaffWithdrawalRow; onClose: () => void; onFlash: (m: string) => void }) {
  const action = useStaffAction(KEY);
  const [reason, setReason] = useState('');
  const st = withdrawalStatus(w);
  const act = async (path: string, body: unknown, message: string) => {
    if ((await action.run(`/v1/staff/withdrawals/${w.id}/${path}`, body)) === null) return;
    onFlash(message);
    onClose();
  };
  const canReturn = w.state === 'ON_HOLD' || w.state === 'READY' || w.state === 'SECOND_APPROVAL';
  return (
    <Dialog isOpen onOpenChange={(o) => (o ? undefined : onClose())} className="adm-dlg" title={fillMessage(t('admin.wd.detail'), { ref: w.ref })}>
      <div className="adm-dlg__body">
        <dl className="adm-glance">
          <Glance label={t('admin.wd.detail.customer')}>{name(w)}</Glance>
          <Glance label={t('admin.wd.detail.amount')}>{`${toman(w.amountIrr)} ${t('common.toman')}`}</Glance>
          <Glance label={t('admin.wd.detail.iban')}>
            <span dir="ltr">{w.ibanMasked ? formatMaskedAccount(w.ibanMasked) : '—'}</span>
          </Glance>
          <Glance label={t('admin.wd.detail.holder')}>{w.holderName ?? '—'}</Glance>
          <Glance label={t('admin.wd.detail.created')}>{when(w.createdAt)}</Glance>
          <Glance label={t('admin.wd.detail.status')}>
            <StatusDot tone={st.tone}>{st.label}</StatusDot>
          </Glance>
          {w.holdUntil ? <Glance label={t('admin.wd.detail.holdUntil')}>{when(w.holdUntil)}</Glance> : null}
          {w.firstApprovedByName ? <Glance label={t('admin.wd.detail.firstBy')}>{w.firstApprovedByName}</Glance> : null}
          {w.paidByName ? (
            <Glance label={t('admin.wd.detail.paidBy')}>
              {w.paidByName} · <bdi>{w.paidTrackingNumber}</bdi>
            </Glance>
          ) : null}
          {w.returnReason ? <Glance label={t('admin.wd.detail.reason')}>{w.returnReason}</Glance> : null}
        </dl>
        {isOpen(w) ? (
          <div className="adm-actions">
            {w.state === 'ON_HOLD' ? (
              <button type="button" className="adm-btn adm-btn--primary" disabled={action.busy} onClick={() => void act('release', {}, t('admin.wd.released'))}>
                {t('admin.wd.release')}
              </button>
            ) : null}
            {w.state === 'READY' && w.needsSecondApproval ? (
              <button type="button" className="adm-btn adm-btn--primary" disabled={action.busy} onClick={() => void act('approve', {}, t('admin.wd.approved'))}>
                {t('admin.wd.approve')}
              </button>
            ) : null}
          </div>
        ) : null}
        {canReturn ? (
          <div className="adm-field">
            <label htmlFor={`ret-${w.id}`} className="adm-field__label">
              {t('admin.wd.returnReason')}
            </label>
            <textarea id={`ret-${w.id}`} className="adm-textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            <button
              type="button"
              className="adm-btn adm-btn--danger-soft"
              disabled={action.busy || reason.trim() === ''}
              onClick={() => void act('return', { reason: reason.trim() }, t('admin.wd.returned'))}
            >
              {t('admin.wd.return')}
            </button>
          </div>
        ) : null}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}
