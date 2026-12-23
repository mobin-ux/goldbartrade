import {
  STAFF_DELIVERY_FILTERS,
  type StaffDeliveryDetail,
  type StaffDeliveryList,
  type StaffDeliveryPiece,
  type StaffDeliveryRow,
} from '@sharghi/contracts';
import { fillMessage, formatDayLabel, formatGramsFromMg, formatMaskedMobile, formatTehranJalali, formatToman, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useDeferredValue, useEffect, useState } from 'react';
import { staffBlob, useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash, type StatusDotTone } from './common.js';
import { Glance, OrderCard } from './orders.js';

/* AdminDelivery.dc.html: requests, setting bars or coins aside, and the hand-over at the gallery. */

type Filter = (typeof STAFF_DELIVERY_FILTERS)[number];
const KEY = ['staff-deliveries'] as const;
const RECEIPT_MAX_BYTES = 700 * 1024;

const grams = (mg: string | bigint): string => formatGramsFromMg(typeof mg === 'bigint' ? mg : BigInt(mg));
/** "۲٫۵" for a bar size (no trailing zeros). */
function sizeText(mg: string): string {
  const v = BigInt(mg);
  const frac = (v % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return toPersianDigits(frac ? `${v / 1000n}٫${frac}` : (v / 1000n).toString());
}
const slotWhen = (iso: string): string => `${formatDayLabel(new Date(iso))} · ${formatTehranJalali(new Date(iso), 'HH:mm')}`;
const slotRange = (start: string, end: string): string =>
  `${formatTehranJalali(new Date(start), 'EEEE d MMMM')} · ${formatTehranJalali(new Date(start), 'HH:mm')}–${formatTehranJalali(new Date(end), 'HH:mm')}`;
const who = (r: StaffDeliveryRow): string => r.customer.name ?? formatMaskedMobile(r.customer.mobileMasked);

export function itemsText(r: Pick<StaffDeliveryRow, 'instrument' | 'barSizeMg' | 'count'>): string {
  return r.instrument === 'GOLD_750' && r.barSizeMg
    ? fillMessage(t('admin.dlv.bars'), { n: toPersianDigits(r.count), size: sizeText(r.barSizeMg) })
    : fillMessage(t('admin.dlv.coins'), { n: toPersianDigits(r.count) });
}

export function totalText(r: Pick<StaffDeliveryRow, 'instrument' | 'quantity'>): string {
  return r.instrument === 'GOLD_750'
    ? fillMessage(t('admin.dlv.grams'), { g: grams(r.quantity) })
    : fillMessage(t('admin.dlv.pieces'), { n: toPersianDigits(r.quantity) });
}

export function deliveryStatus(r: StaffDeliveryRow): { tone: StatusDotTone; label: string } {
  switch (r.status) {
    case 'REQUESTED':
      return r.stockShort ? { tone: 'danger', label: t('admin.dlv.st.short') } : { tone: 'warning', label: t('admin.dlv.st.REQUESTED') };
    case 'READY':
      return { tone: 'success', label: t('admin.dlv.st.READY') };
    case 'DELIVERED':
      return { tone: 'neutral', label: t('admin.dlv.st.DELIVERED') };
    default:
      return { tone: 'neutral', label: t('admin.dlv.st.CANCELLED') };
  }
}

export function DeliveryPage() {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [q, setQ] = useState('');
  const search = useDeferredValue(q.trim());
  const [selected, setSelected] = useState<string | null>(null);
  const flash = useFlash();
  const list = useStaffQuery<StaffDeliveryList>([...KEY, filter], `/v1/staff/deliveries?status=${filter}&limit=100`, { refetchIntervalMs: 15_000 });
  const d = list.data;
  const needle = search.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
  const rows = (d?.deliveries ?? []).filter(
    (r) => needle === '' || String(r.number).includes(needle) || (r.customer.name ?? '').includes(needle) || r.customer.mobileMasked.includes(needle),
  );
  const current = selected ?? rows[0]?.id ?? null;

  return (
    <>
      <AdmPageHead title={t('admin.nav.delivery')} subtitle={t('admin.dlv.subtitle')} />
      {d ? (
        <div className="adm-ocards">
          <OrderCard
            label={t('admin.dlv.kpi.requested')}
            value={toPersianDigits(d.kpis.requested)}
            hint={d.kpis.requestedShort > 0 ? fillMessage(t('admin.dlv.kpi.requestedShort'), { n: toPersianDigits(d.kpis.requestedShort) }) : t('admin.dlv.kpi.requestedOk')}
          />
          <OrderCard
            label={t('admin.dlv.kpi.ready')}
            value={toPersianDigits(d.kpis.ready)}
            hint={d.kpis.nextReadySlot ? fillMessage(t('admin.dlv.kpi.nextSlot'), { when: slotWhen(d.kpis.nextReadySlot) }) : t('admin.dlv.kpi.noSlot')}
          />
          <OrderCard
            label={t('admin.dlv.kpi.month')}
            value={toPersianDigits(d.kpis.monthCount)}
            unit={t('admin.dlv.kpi.monthUnit')}
            hint={fillMessage(t('admin.dlv.kpi.monthHint'), { grams: grams(d.kpis.monthGoldMg), coins: toPersianDigits(d.kpis.monthCoins) })}
          />
        </div>
      ) : null}

      <div className="adm-split adm-dlv">
        <section className="adm-card adm-card--list" aria-label={t('admin.dlv.list')}>
          <div className="adm-ofilters">
            <div role="radiogroup" aria-label={t('admin.dlv.filter')} className="adm-chips">
              {STAFF_DELIVERY_FILTERS.map((f) => (
                <label key={f} className="adm-chip">
                  <input
                    type="radio"
                    name="dt"
                    checked={filter === f}
                    onChange={() => {
                      setFilter(f);
                      setSelected(null);
                    }}
                  />
                  <span>
                    {t(`admin.dlv.tab.${f}`)}
                    {(f === 'REQUESTED' || f === 'READY') && d && d.counts[f] > 0 ? (
                      <>
                        {' '}
                        <span className="adm-chip__count">{toPersianDigits(d.counts[f])}</span>
                      </>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
            <div className="adm-ofilters__tools">
              <label className="adm-osearch">
                <I.SearchIcon size={16} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.dlv.search')} aria-label={t('admin.dlv.search')} />
              </label>
            </div>
          </div>
          {list.isPending ? (
            <TableSkeleton />
          ) : list.isError || !d ? (
            <LoadError error={list.error} />
          ) : (
            <div className="adm-hscroll">
              <table className="adm-tbl adm-dlv__tbl" aria-label={t('admin.dlv.list')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.dlv.col.number')}</th>
                    <th scope="col">{t('admin.customer')}</th>
                    <th scope="col">{t('admin.dlv.col.items')}</th>
                    <th scope="col" className="adm-o1">
                      {t('admin.dlv.col.total')}
                    </th>
                    <th scope="col" className="adm-o2">
                      {t('admin.dlv.col.slot')}
                    </th>
                    <th scope="col">{t('admin.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const st = deliveryStatus(r);
                    return (
                      <tr key={r.id} data-sel={r.id === current ? '1' : undefined}>
                        <td>
                          <button type="button" className="adm-wd__ref" aria-pressed={r.id === current} onClick={() => setSelected(r.id)}>
                            {toPersianDigits(r.number)}
                          </button>
                        </td>
                        <td>
                          <span className="adm-who">
                            <span className="adm-who__name">{r.customer.name ?? '—'}</span>
                            <span className="adm-who__sub">
                              <span dir="ltr">{formatMaskedMobile(r.customer.mobileMasked)}</span>
                            </span>
                          </span>
                        </td>
                        <td>{itemsText(r)}</td>
                        <td className="adm-o1">{totalText(r)}</td>
                        <td className="adm-o2">{slotWhen(r.slotStart)}</td>
                        <td>
                          <StatusDot tone={st.tone}>{st.label}</StatusDot>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length === 0 ? <p className="adm-empty adm-card__body">{t('admin.dlv.empty')}</p> : null}
            </div>
          )}
        </section>

        <div className="adm-stack">
          {current ? (
            <DetailCard key={current} id={current} onFlash={flash.show} />
          ) : (
            <AdmCard titleId="dd-t" title={t('admin.nav.delivery')}>
              <p className="adm-empty adm-card__body">{t('admin.dlv.pick')}</p>
            </AdmCard>
          )}
        </div>
      </div>
      <Flash message={flash.message} />
    </>
  );
}

function DetailCard({ id, onFlash }: { id: string; onFlash: (m: string) => void }) {
  const key = [...KEY, 'detail', id] as const;
  const q = useStaffQuery<StaffDeliveryDetail>(key, `/v1/staff/deliveries/${id}`, { refetchIntervalMs: 15_000 });
  const [dialog, setDialog] = useState<'reschedule' | 'cancel' | null>(null);
  if (q.isPending) {
    return (
      <AdmCard titleId="dd-t" title={t('admin.nav.delivery')}>
        <TableSkeleton />
      </AdmCard>
    );
  }
  if (q.isError) return <LoadError error={q.error} />;
  const detail = q.data;
  const r = detail.delivery;
  const open = r.status === 'REQUESTED' || r.status === 'READY';
  const gold = r.instrument === 'GOLD_750';
  const left = gold ? fillMessage(t('admin.dlv.grams'), { g: grams(r.customerAvailable) }) : fillMessage(t('admin.dlv.pieces'), { n: toPersianDigits(r.customerAvailable) });
  return (
    <AdmCard
      titleId="dd-t"
      title={fillMessage(t('admin.dlv.detail'), { n: toPersianDigits(r.number), name: who(r) })}
      actions={
        <Link to="/customers/$id" params={{ id: r.customer.id }} className="adm-btn adm-btn--ghost adm-btn--sm">
          <span>{t('admin.customer')}</span>
        </Link>
      }
    >
      <div className="adm-card__body adm-dlv__detail">
        <dl className="adm-glance">
          <Glance label={t('admin.dlv.d.items')}>{itemsText(r)}</Glance>
          {open ? <Glance label={t('admin.dlv.d.reserved')}>{fillMessage(t('admin.dlv.d.reservedValue'), { amount: totalText(r) })}</Glance> : null}
          <Glance label={t('admin.dlv.d.left')}>{left}</Glance>
          <Glance label={gold ? t('admin.dlv.d.pieces') : t('admin.dlv.d.piecesCoin')}>
            {r.pieces.length > 0 ? (
              <bdi>{r.pieces.map((p) => p.code).join(' و ')}</bdi>
            ) : (
              t('admin.dlv.d.none')
            )}
          </Glance>
          <Glance label={t('admin.dlv.d.slot')}>{slotRange(r.slotStart, r.slotEnd)}</Glance>
          <Glance label={t('admin.dlv.d.place')}>{detail.gallery.name}</Glance>
          <Glance label={t('admin.dlv.d.fee')}>{`${formatToman(BigInt(r.feeToman))} ${t('common.toman')}`}</Glance>
          <Glance label={t('admin.dlv.d.code')}>
            <span dir="ltr">{r.code}</span>
          </Glance>
          {r.codeSentAt ? (
            <Glance label={t('admin.dlv.d.codeSent')}>
              {fillMessage(t('admin.dlv.d.codeSentValue'), {
                when: slotWhen(r.codeSentAt),
                n: toPersianDigits(r.codeAttempts),
                max: toPersianDigits(r.codeMaxAttempts),
              })}
            </Glance>
          ) : null}
          {r.preparedByName ? <Glance label={t('admin.dlv.d.preparedBy')}>{r.preparedByName}</Glance> : null}
          {r.deliveredByName && r.deliveredAt ? <Glance label={t('admin.dlv.d.deliveredBy')}>{`${r.deliveredByName} · ${slotWhen(r.deliveredAt)}`}</Glance> : null}
          {r.cancelledAt ? (
            <Glance label={t('admin.dlv.d.cancelled')}>
              {`${slotWhen(r.cancelledAt)} · ${r.cancelledBy === 'customer' ? t('admin.dlv.d.cancelledByCustomer') : (r.cancelReason ?? '')}`}
            </Glance>
          ) : null}
        </dl>

        {r.status === 'REQUESTED' ? <PrepareForm detail={detail} onFlash={onFlash} /> : null}
        {r.status === 'READY' ? <HandOverForm detail={detail} onFlash={onFlash} /> : null}
        {r.status === 'DELIVERED' && r.hasReceipt ? <ReceiptLink id={r.id} /> : null}

        {open ? (
          <div className="adm-actions adm-dlv__more">
            <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setDialog('reschedule')}>
              <I.CalendarIcon size={18} />
              <span>{t('admin.dlv.reschedule')}</span>
            </button>
            <button type="button" className="adm-btn adm-btn--danger-soft" onClick={() => setDialog('cancel')}>
              <span>{t('admin.dlv.cancel')}</span>
            </button>
          </div>
        ) : null}
      </div>
      {dialog === 'reschedule' ? <RescheduleDialog detail={detail} onClose={() => setDialog(null)} onFlash={onFlash} /> : null}
      {dialog === 'cancel' ? <CancelDialog detail={detail} onClose={() => setDialog(null)} onFlash={onFlash} /> : null}
    </AdmCard>
  );
}

function pieceLabel(p: StaffDeliveryPiece): string {
  return p.kind === 'DELIVERY_BAR'
    ? fillMessage(t('admin.dlv.piece.bar'), { code: p.code, g: p.eq750Mg ? grams(p.eq750Mg) : '—', loc: p.location })
    : fillMessage(t('admin.dlv.piece.coin'), { code: p.code, n: toPersianDigits(p.coinCount ?? '0'), seal: p.sealNumber ?? '—', loc: p.location });
}

function SessionSelect({ detail, value, onChange }: { detail: StaffDeliveryDetail; value: string; onChange: (v: string) => void }) {
  if (detail.safeSessions.length === 0) return <Alert tone="warning" title={t('admin.dlv.noSession')} />;
  return (
    <div className="adm-field">
      <label htmlFor="dlv-session" className="adm-field__label">
        {t('admin.dlv.session')}
      </label>
      <div className="adm-inp">
        <select id="dlv-session" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t('admin.dlv.pickSession')}</option>
          {detail.safeSessions.map((s) => (
            <option key={s.id} value={s.id}>
              {[s.note, s.openerName, s.confirmerName, s.openedAt ? slotWhen(s.openedAt) : null].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function PrepareForm({ detail, onFlash }: { detail: StaffDeliveryDetail; onFlash: (m: string) => void }) {
  const r = detail.delivery;
  const gold = r.instrument === 'GOLD_750';
  const action = useStaffAction(KEY);
  /** In the order staff picked them: batches are taken whole until the last one, which may be split. */
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [session, setSession] = useState('');
  const [seal, setSeal] = useState('');
  const chosen = picked.map((id) => detail.candidates.find((p) => p.id === id)).filter((p): p is StaffDeliveryPiece => p !== undefined);
  const plan = gold ? null : coinPlan(chosen, BigInt(r.count));
  const split = plan?.split ?? null;
  const valid = gold ? chosen.length === r.count : plan !== null && plan.ok && (split === null || (session !== '' && seal.trim() !== ''));
  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  async function submit() {
    const body: Record<string, unknown> = { pieceIds: chosen.map((p) => p.id) };
    if (split) Object.assign(body, { safeSessionId: session, remainderSealNumber: seal.trim() });
    if ((await action.run(`/v1/staff/deliveries/${r.id}/prepare`, body)) !== null) onFlash(t('admin.dlv.prepared'));
  }
  return (
    <div className="adm-dlv__form">
      <span className="adm-dlv__label">{t('admin.dlv.setAside')}</span>
      <p className="adm-caption">
        {gold ? fillMessage(t('admin.dlv.setAsideHint'), { n: toPersianDigits(r.count) }) : fillMessage(t('admin.dlv.setAsideCoinHint'), { n: toPersianDigits(r.count) })}
      </p>
      {detail.candidates.length === 0 ? (
        <Alert tone="warning" title={t('admin.dlv.noCandidates')} />
      ) : (
        <div className="adm-dlv__checks">
          {detail.candidates.map((p) => (
            <label key={p.id} className="adm-dlv__check">
              <span className="adm-cbx">
                <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
                <span className="adm-cbx__box" aria-hidden="true">
                  <I.CheckIcon size={14} />
                </span>
              </span>
              <bdi>{pieceLabel(p)}</bdi>
            </label>
          ))}
        </div>
      )}
      {split ? (
        <>
          <Alert tone="info" title={fillMessage(t('admin.dlv.splitNeeded'), { take: toPersianDigits(split.take.toString()), rest: toPersianDigits(split.remainder.toString()) })} />
          <SessionSelect detail={detail} value={session} onChange={setSession} />
          <div className="adm-field">
            <label htmlFor="dlv-seal" className="adm-field__label">
              {t('admin.dlv.remainderSeal')}
            </label>
            <span className="adm-inp">
              <input id="dlv-seal" dir="ltr" maxLength={64} value={seal} onChange={(e) => setSeal(e.target.value)} />
            </span>
          </div>
        </>
      ) : null}
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
      <div className="adm-actions">
        <button type="button" className="adm-btn adm-btn--primary" disabled={!valid || action.busy} onClick={() => void submit()}>
          <I.CheckIcon size={18} />
          <span>{t('admin.dlv.prepare')}</span>
        </button>
      </div>
    </div>
  );
}

/** Mirrors the server's P6-12 plan (`planCoinTake`) so the form can say what will happen. */
function coinPlan(batches: readonly StaffDeliveryPiece[], need: bigint): { ok: boolean; split: { take: bigint; remainder: bigint } | null } {
  let remaining = need;
  let split: { take: bigint; remainder: bigint } | null = null;
  for (const b of batches) {
    const count = BigInt(b.coinCount ?? '0');
    if (remaining === 0n) return { ok: false, split: null };
    if (count <= remaining) remaining -= count;
    else {
      split = { take: remaining, remainder: count - remaining };
      remaining = 0n;
    }
  }
  return { ok: remaining === 0n, split };
}

async function readImage(file: File): Promise<{ contentType: 'image/jpeg' | 'image/png'; dataBase64: string } | null> {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { contentType: file.type, dataBase64: btoa(bin) };
}

function HandOverForm({ detail, onFlash }: { detail: StaffDeliveryDetail; onFlash: (m: string) => void }) {
  const r = detail.delivery;
  const action = useStaffAction(KEY);
  const resend = useStaffAction(KEY);
  const [idChecked, setIdChecked] = useState(false);
  const [code, setCode] = useState('');
  const [session, setSession] = useState('');
  const [receipt, setReceipt] = useState<{ contentType: 'image/jpeg' | 'image/png'; dataBase64: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const codeOk = /^[0-9]{6}$/.test(code);
  const valid = idChecked && codeOk && receipt !== null && session !== '';
  async function submit() {
    if (!receipt) return;
    const res = await action.run(`/v1/staff/deliveries/${r.id}/hand-over`, { safeSessionId: session, code, idChecked: true, receipt });
    if (res !== null) onFlash(fillMessage(t('admin.dlv.handedOver'), { amount: totalText(r) }));
    else setCode('');
  }
  return (
    <div className="adm-dlv__form">
      <span className="adm-dlv__label">{t('admin.dlv.atHandOver')}</span>
      <div className="adm-dlv__checks">
        <label className="adm-dlv__check">
          <span className="adm-cbx">
            <input type="checkbox" checked={idChecked} onChange={(e) => setIdChecked(e.target.checked)} />
            <span className="adm-cbx__box" aria-hidden="true">
              <I.CheckIcon size={14} />
            </span>
          </span>
          <span>{t('admin.dlv.check.id')}</span>
        </label>
        <div className="adm-dlv__check">
          <span className={codeOk ? 'adm-dep__ci adm-dep__ci--ok' : 'adm-dep__ci adm-dep__ci--wait'}>{codeOk ? <I.CheckCircleIcon /> : <I.WarningIcon size={18} />}</span>
          <span className="adm-dlv__grow">
            <label htmlFor="dlv-code">{t('admin.dlv.check.code')}</label>
            <span className="adm-inp adm-dlv__code">
              <input
                id="dlv-code"
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder={t('admin.dlv.code')}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/\D/g, '').slice(0, 6))}
              />
            </span>
          </span>
        </div>
        <div className="adm-dlv__check">
          <span className={receipt ? 'adm-dep__ci adm-dep__ci--ok' : 'adm-dep__ci adm-dep__ci--wait'}>{receipt ? <I.CheckCircleIcon /> : <I.WarningIcon size={18} />}</span>
          <span className="adm-dlv__grow">
            <label htmlFor="dlv-receipt">{t('admin.dlv.check.receipt')}</label>
            <input
              id="dlv-receipt"
              type="file"
              accept="image/jpeg,image/png"
              aria-describedby="dlv-receipt-hint"
              onChange={(e) => {
                const f = e.target.files?.[0];
                setReceipt(null);
                setFileError(null);
                if (!f) return;
                if (f.size > RECEIPT_MAX_BYTES) {
                  setFileError(t('admin.dlv.receiptTooBig'));
                  return;
                }
                void readImage(f).then((img) => (img ? setReceipt(img) : setFileError(t('admin.dlv.receiptFile'))));
              }}
            />
            <span id="dlv-receipt-hint" className="adm-caption">
              {fileError ?? t('admin.dlv.receiptFile')}
            </span>
          </span>
        </div>
      </div>
      <SessionSelect detail={detail} value={session} onChange={setSession} />
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
      {resend.error ? <Alert tone="danger" title={resend.error} /> : null}
      <div className="adm-actions">
        <button
          type="button"
          className="adm-btn adm-btn--secondary"
          disabled={resend.busy}
          onClick={() => void resend.run(`/v1/staff/deliveries/${r.id}/resend-code`, {}).then((res) => (res !== null ? onFlash(t('admin.dlv.resent')) : undefined))}
        >
          <span>{t('admin.dlv.resend')}</span>
        </button>
        <button type="button" className="adm-btn adm-btn--primary" disabled={!valid || action.busy} onClick={() => void submit()}>
          <I.CheckIcon size={18} />
          <span>{t('admin.dlv.handOver')}</span>
        </button>
      </div>
    </div>
  );
}

function ReceiptLink({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  async function open() {
    try {
      const next = url ?? URL.createObjectURL(await staffBlob(`/v1/staff/deliveries/${id}/receipt`));
      setUrl(next);
      window.open(next, '_blank', 'noopener');
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className="adm-actions">
      <button type="button" className="adm-btn adm-btn--secondary" onClick={() => void open()}>
        <span>{t('admin.dlv.viewReceipt')}</span>
      </button>
      {failed ? <span className="adm-caption">{t('common.error')}</span> : null}
    </div>
  );
}

function RescheduleDialog({ detail, onClose, onFlash }: { detail: StaffDeliveryDetail; onClose: () => void; onFlash: (m: string) => void }) {
  const r = detail.delivery;
  const action = useStaffAction(KEY);
  const [slot, setSlot] = useState('');
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={fillMessage(t('admin.dlv.rescheduleTitle'), { n: toPersianDigits(r.number) })}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={slot === '' || action.busy}
            onClick={() =>
              void action.run(`/v1/staff/deliveries/${r.id}/reschedule`, { slotStart: slot }).then((res) => {
                if (res === null) return;
                onFlash(t('admin.dlv.rescheduled'));
                onClose();
              })
            }
          >
            {t('admin.dlv.reschedule')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <div className="adm-field">
          <label htmlFor="dlv-slot" className="adm-field__label">
            {t('admin.dlv.newSlot')}
          </label>
          <div className="adm-inp">
            <select id="dlv-slot" value={slot} onChange={(e) => setSlot(e.target.value)}>
              <option value="">{t('admin.dlv.pickSlot')}</option>
              {detail.days.flatMap((day) =>
                day.slots.map((s) => (
                  <option key={s.start} value={s.start} disabled={s.full || s.start === r.slotStart}>
                    {`${slotRange(s.start, s.end)}${s.full ? ` · ${t('admin.dlv.full')}` : ''}`}
                  </option>
                )),
              )}
            </select>
          </div>
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

function CancelDialog({ detail, onClose, onFlash }: { detail: StaffDeliveryDetail; onClose: () => void; onFlash: (m: string) => void }) {
  const r = detail.delivery;
  const action = useStaffAction(KEY);
  const [reason, setReason] = useState('');
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={fillMessage(t('admin.dlv.cancelTitle'), { n: toPersianDigits(r.number) })}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--danger"
            disabled={reason.trim() === '' || action.busy}
            onClick={() =>
              void action.run(`/v1/staff/deliveries/${r.id}/cancel`, { reason: reason.trim() }).then((res) => {
                if (res === null) return;
                onFlash(t('admin.dlv.cancelled'));
                onClose();
              })
            }
          >
            {t('admin.dlv.cancel')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.dlv.cancelHint')}</p>
        <div className="adm-field">
          <label htmlFor="dlv-reason" className="adm-field__label">
            {t('admin.dlv.cancelReason')}
          </label>
          <textarea id="dlv-reason" className="adm-textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}
