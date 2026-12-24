import {
  PIECE_FILTERS,
  SAFE_PURPOSES,
  type InventoryPieceList,
  type InventoryPieceView,
  type PieceFilter,
  type SafePurpose,
  type SafeSessionView,
  type TreasuryView,
  type VaultCountView,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatDayLabel,
  formatGramsFromMg,
  formatGramsGrouped,
  formatPpmPercent,
  formatTehranJalali,
  normaliseDigits,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import * as I from '../icons.js';
import { useRuleText } from '../two-person.js';
import {
  AdmCard,
  AdmPageHead,
  Flash,
  LoadError,
  StatusDot,
  TableSkeleton,
  useFlash,
  type StatusDotTone,
} from './common.js';
import { Glance, OrderCard } from './orders.js';

const TREASURY_KEY = ['staff-treasury'] as const;
const PER_PAGE = 9;

const digitsOnly = (v: string): string => normaliseDigits(v).replace(/[^0-9]/g, '');
const count = (n: number | string): string => toPersianDigits(n);
const clock = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
const when = (iso: string, now: string): string =>
  `${formatDayLabel(new Date(iso), new Date(now))} ${clock(iso)}`;
const gramsText = (mg: string | bigint): string =>
  `${formatGramsFromMg(BigInt(mg))} ${t('admin.treasury.grams')}`;

/** "۲٫۵" for 2,500 mg: grams without trailing zeros (bar sizes on the boards). */
export function gramsShort(mg: string | bigint): string {
  const text = formatGramsFromMg(BigInt(mg));
  return text.includes('٫') ? text.replace(/۰+$/, '').replace(/٫$/, '') : text;
}

const STATUS_TONE: Record<InventoryPieceView['status'], StatusDotTone> = {
  FREE: 'success',
  RESERVED_DELIVERY: 'warning',
  IN_TRANSIT: 'neutral',
  DELIVERED: 'neutral',
  CONVERTED: 'neutral',
};

function kindText(p: InventoryPieceView): string {
  if (p.kind === 'DELIVERY_BAR' && p.scaleWeightMg)
    return fillMessage(t('admin.treasury.barOf'), { size: gramsShort(p.scaleWeightMg) });
  return t(`admin.treasury.kind.${p.kind}`);
}

/** The "انگ، آزمایشگاه و محل" cell: what identifies the piece, then where it is. */
function pieceMark(p: InventoryPieceView): { main: string; sub: string } {
  if (p.kind === 'COIN_BATCH') {
    return {
      main: fillMessage(t('admin.treasury.coinBatch'), {
        n: count(p.coinCount ?? '0'),
        seal: toPersianDigits(p.sealNumber ?? '—'),
      }),
      sub: p.location,
    };
  }
  if (p.kind === 'HEDGE_IN_TRANSIT' || p.status === 'IN_TRANSIT') {
    return {
      main: p.sourceName
        ? fillMessage(t('admin.treasury.fromSource'), { name: p.sourceName })
        : t('admin.treasury.status.IN_TRANSIT'),
      sub: p.status === 'IN_TRANSIT' ? '—' : p.location,
    };
  }
  if (p.kind === 'DELIVERY_BAR')
    return {
      main: fillMessage(t('admin.treasury.barCode'), { code: toPersianDigits(p.assayCode ?? '—') }),
      sub: p.location,
    };
  const parts = [
    p.assayCode ? `${t('admin.treasury.assay')} ${toPersianDigits(p.assayCode)}` : null,
    p.lab,
  ].filter((x): x is string => !!x);
  return { main: parts.length ? parts.join(' · ') : '—', sub: p.location };
}

export function TreasuryPage() {
  const rule = useRuleText();
  const q = useStaffQuery<{ treasury: TreasuryView }>(TREASURY_KEY, '/v1/staff/treasury', {
    refetchIntervalMs: 15_000,
  });
  useStaffStream({ desk: [TREASURY_KEY] });
  const flash = useFlash();
  const [dialog, setDialog] = useState<'intake' | 'count' | SafePurpose | null>(null);
  const v = q.data?.treasury;
  return (
    <>
      <AdmPageHead title={t('admin.treasury')} subtitle={t('admin.treasury.subtitle')}>
        <button
          type="button"
          className="adm-btn adm-btn--secondary "
          disabled={!v}
          onClick={() => setDialog('intake')}
        >
          <I.PlusIcon size={18} />
          {t('admin.treasury.intake')}
        </button>
        <button
          type="button"
          className="adm-btn adm-btn--primary "
          disabled={!v}
          onClick={() => setDialog('count')}
        >
          <I.TreasuryIcon size={18} />
          {t('admin.treasury.dailyCount')}
        </button>
      </AdmPageHead>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !v ? (
        <LoadError error={q.error} />
      ) : (
        <>
          <CountDiffAlert v={v} onFlash={flash.show} />
          <Kpis v={v} />
          <div className="adm-trs">
            <PiecesCard />
            <div className="adm-stack">
              <CountCard v={v} onStart={() => setDialog('count')} />
              <BarsCard v={v} />
              <SafeCard v={v} onFlash={flash.show} />
            </div>
          </div>
          {dialog === 'intake' ? (
            <IntakeDialog
              v={v}
              onClose={() => setDialog(null)}
              onRequest={() => setDialog('INTAKE')}
              onDone={() => flash.show(t('admin.treasury.intakeDone'))}
            />
          ) : null}
          {dialog === 'count' ? (
            <CountDialog
              v={v}
              onClose={() => setDialog(null)}
              onRequest={() => setDialog('COUNT')}
              onFlash={flash.show}
            />
          ) : null}
          {dialog && (SAFE_PURPOSES as readonly string[]).includes(dialog) ? (
            <SafeRequestDialog
              initial={dialog as SafePurpose}
              onClose={() => setDialog(null)}
              onDone={() => flash.show(rule('admin.treasury.safeRequested'))}
            />
          ) : null}
        </>
      )}
      <Flash message={flash.message} />
    </>
  );
}

function Kpis({ v }: { v: TreasuryView }) {
  const g = v.gold;
  const c = v.coins;
  const healthy = g.coveragePpm === null || BigInt(g.coveragePpm) >= 1_000_000n;
  const coinOwned = BigInt(c.vault) - BigInt(c.customerLiabilities);
  return (
    <div className="adm-ocards adm-ocards--5">
      <OrderCard
        label={t('admin.treasury.coverage')}
        value={g.coveragePpm ? formatPpmPercent(g.coveragePpm) : '—'}
        hint={t(healthy ? 'admin.treasury.coverageHealthy' : 'admin.treasury.coverageBreach')}
      />
      <OrderCard
        label={t('admin.treasury.vaultGold')}
        value={formatGramsGrouped(BigInt(g.vault))}
        unit={t('admin.treasury.grams')}
        hint={
          g.source === 'LEDGER'
            ? t('admin.treasury.sourceLedgerShort')
            : fillMessage(t('admin.treasury.vaultHint'), { n: count(g.backingPieces) })
        }
      />
      <OrderCard
        label={t('admin.treasury.liabilities')}
        value={formatGramsGrouped(BigInt(g.customerLiabilities))}
        unit={t('admin.treasury.grams')}
        hint={fillMessage(t('admin.treasury.holders'), { n: count(v.goldHolders) })}
      />
      <OrderCard
        label={t('admin.treasury.sellCapacity')}
        value={formatGramsGrouped(BigInt(g.capacity))}
        unit={t('admin.treasury.grams')}
        hint={t('admin.treasury.sellCapacityHint')}
      />
      <OrderCard
        label={t('admin.treasury.kind.COIN_BATCH')}
        value={count(c.vault)}
        unit={t('admin.treasury.coinsUnit')}
        hint={fillMessage(t('admin.treasury.coinHint'), {
          owed: count(c.customerLiabilities),
          owned: count(coinOwned.toString()),
        })}
      />
    </div>
  );
}

function CountDiffAlert({ v, onFlash }: { v: TreasuryView; onFlash: (m: string) => void }) {
  const action = useStaffAction(TREASURY_KEY);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  if (!v.countDiffOpen) return null;
  const amount = (i: TreasuryView['openItems'][number]) =>
    i.unit === 'XAU750_MG' ? gramsText(i.amount) : `${count(i.amount)} ${t('admin.treasury.coin')}`;
  const item = v.openItems.find((i) => i.id === open);
  return (
    <div className="adm-trs__alert">
      <Alert tone="danger" title={t('admin.treasury.countDiffOpen')}>
        {v.openItems.map((i) => (
          <div key={i.id} className="adm-trs__diff">
            <span>
              {t('admin.treasury.diffWithLedger')}: <bdi>{amount(i)}</bdi>
            </span>
            <button
              type="button"
              className="adm-btn adm-btn--danger-soft adm-btn--sm"
              onClick={() => setOpen(i.id)}
            >
              {t('admin.treasury.waive')}
            </button>
          </div>
        ))}
      </Alert>
      {item ? (
        <Dialog
          isOpen
          onOpenChange={(o) => (o ? undefined : setOpen(null))}
          role="alertdialog"
          className="adm-dlg"
          title={t('admin.treasury.waive')}
          footer={
            <>
              <button
                type="button"
                className="adm-btn adm-btn--secondary"
                onClick={() => setOpen(null)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--danger"
                disabled={action.busy || note.trim() === ''}
                onClick={async () => {
                  if (
                    (await action.run(`/v1/staff/vault-counts/reconciliation/${item.id}/waive`, {
                      note: note.trim(),
                    })) === null
                  )
                    return;
                  setOpen(null);
                  onFlash(t('admin.treasury.waived'));
                }}
              >
                {t('admin.treasury.waive')}
              </button>
            </>
          }
        >
          <div className="adm-dlg__body">
            <p className="adm-dlg__text">
              {fillMessage(t('admin.treasury.waiveText'), { amount: amount(item) })}
            </p>
            <TextArea
              id="waive-note"
              label={t('admin.treasury.waiveNote')}
              value={note}
              onChange={setNote}
            />
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function PiecesCard() {
  const [filter, setFilter] = useState<PieceFilter>('ALL');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const params = new URLSearchParams({ filter, offset: String(offset), limit: String(PER_PAGE) });
  if (search.trim()) params.set('q', normaliseDigits(search.trim()));
  const q = useStaffQuery<InventoryPieceList>(
    [...TREASURY_KEY, 'pieces', params.toString()],
    `/v1/staff/inventory/pieces?${params.toString()}`,
  );
  const list = q.data;
  return (
    <section className="adm-card adm-trs__pieces" aria-labelledby="trs-p">
      <div className="adm-card__head">
        <div className="adm-card__titles">
          <h2 id="trs-p" className="adm-card__title">
            {t('admin.treasury.pieces')}
          </h2>
          <p className="adm-caption">{t('admin.treasury.piecesNote')}</p>
        </div>
      </div>
      <div className="adm-ofilters">
        <div role="radiogroup" aria-label={t('admin.treasury.filter')} className="adm-chips">
          {PIECE_FILTERS.map((f) => (
            <label key={f} className="adm-chip">
              <input
                type="radio"
                name="trs-f"
                checked={filter === f}
                onChange={() => {
                  setFilter(f);
                  setOffset(0);
                }}
              />
              <span>
                {t(`admin.treasury.filter.${f}`)}
                {list ? (
                  <>
                    {' '}
                    <span className="adm-chip__count">{count(list.counts[f])}</span>
                  </>
                ) : null}
              </span>
            </label>
          ))}
        </div>
        <div className="adm-ofilters__tools">
          <label className="adm-osearch adm-trs__search">
            <I.SearchIcon size={16} />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder={t('admin.treasury.search')}
              aria-label={t('admin.treasury.search')}
            />
          </label>
        </div>
      </div>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !list ? (
        <LoadError error={q.error} />
      ) : (
        <>
          <div className="adm-hscroll">
            <table className="adm-tbl adm-trs__tbl" aria-label={t('admin.treasury.pieces')}>
              <thead>
                <tr>
                  <th scope="col">{t('admin.treasury.col.code')}</th>
                  <th scope="col">{t('admin.treasury.col.kind')}</th>
                  <th scope="col">{t('admin.treasury.col.weight')}</th>
                  <th scope="col">{t('admin.treasury.col.purity')}</th>
                  <th scope="col">{t('admin.treasury.col.eq750')}</th>
                  <th scope="col">{t('admin.treasury.col.assay')}</th>
                  <th scope="col">{t('admin.treasury.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.pieces.map((p) => {
                  const mark = pieceMark(p);
                  return (
                    <tr key={p.id}>
                      <td>
                        <bdi className="adm-trs__code">{toPersianDigits(p.code)}</bdi>
                      </td>
                      <td>{kindText(p)}</td>
                      <td>
                        {p.scaleWeightMg
                          ? gramsText(p.scaleWeightMg)
                          : `${count(p.coinCount ?? '0')} ${t('admin.treasury.coinsUnit')}`}
                      </td>
                      <td>{p.purityPpt ? count(p.purityPpt) : '—'}</td>
                      <td>{p.eq750Mg ? gramsText(p.eq750Mg) : '—'}</td>
                      <td>
                        <span className="adm-who">
                          <span className="adm-trs__mark">{mark.main}</span>
                          <span className="adm-who__sub">{mark.sub}</span>
                        </span>
                      </td>
                      <td>
                        <StatusDot tone={STATUS_TONE[p.status]}>
                          {t(`admin.treasury.status.${p.status}`)}
                        </StatusDot>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.pieces.length === 0 ? (
              <p className="adm-empty adm-card__body">{t('common.empty')}</p>
            ) : null}
          </div>
          <div className="adm-pager">
            <span className="adm-caption">
              {fillMessage(t('admin.treasury.showing'), {
                n: count(list.pieces.length),
                total: count(list.total),
              })}
            </span>
            <div className="adm-pager__nav">
              <button
                type="button"
                className="adm-iconbtn"
                aria-label={t('admin.orders.prevPage')}
                title={t('admin.orders.prevPage')}
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PER_PAGE))}
              >
                <I.ChevronStartIcon size={18} />
              </button>
              <span className="adm-pager__page">
                {fillMessage(t('admin.orders.page'), {
                  page: count(Math.floor(offset / PER_PAGE) + 1),
                  pages: count(Math.max(1, Math.ceil(list.total / PER_PAGE))),
                })}
              </span>
              <button
                type="button"
                className="adm-iconbtn"
                aria-label={t('admin.orders.nextPage')}
                title={t('admin.orders.nextPage')}
                disabled={offset + PER_PAGE >= list.total}
                onClick={() => setOffset(offset + PER_PAGE)}
              >
                <I.ChevronIcon size={18} />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

const countPeople = (c: VaultCountView): string =>
  [c.starterName, c.confirmerName].filter((p): p is string => !!p).join(' و ');

function todayState(v: TreasuryView, awaiting: string): string {
  if (v.activeCount) return awaiting;
  const last = v.lastCount?.completedAt;
  if (
    last &&
    formatDayLabel(new Date(last), new Date(v.now)) ===
      formatDayLabel(new Date(v.now), new Date(v.now))
  ) {
    return fillMessage(t('admin.treasury.count.doneAt'), { time: clock(last) });
  }
  return t('admin.treasury.count.notYet');
}

function CountCard({ v, onStart }: { v: TreasuryView; onStart: () => void }) {
  const rule = useRuleText();
  const last = v.lastCount;
  return (
    <AdmCard titleId="trs-c" title={t('admin.treasury.dailyCount')}>
      <div className="adm-card__body adm-trs__count">
        <dl className="adm-glance">
          <Glance label={t('admin.treasury.lastCount')}>
            {last?.completedAt ? when(last.completedAt, v.now) : '—'}
          </Glance>
          <Glance label={t('admin.treasury.counters')}>
            {last ? countPeople(last) || '—' : '—'}
          </Glance>
          <Glance label={t('admin.treasury.diffWithLedger')}>
            {last ? (
              <span
                className={
                  last.goldDiffMg === '0' && last.coinDiff === '0' ? 'adm-trs__ok' : 'adm-trs__bad'
                }
              >
                {`${gramsText(last.goldDiffMg ?? '0')} · ${count(last.coinDiff ?? '0')} ${t('admin.treasury.coin')}`}
              </span>
            ) : (
              '—'
            )}
          </Glance>
          <Glance label={t('admin.treasury.todayCount')}>{todayState(v, rule('admin.treasury.count.awaiting'))}</Glance>
        </dl>
        <button type="button" className="adm-btn adm-btn--primary adm-trs__wide" onClick={onStart}>
          <I.TreasuryIcon size={18} />
          {t(v.activeCount ? 'admin.treasury.count.review' : 'admin.treasury.startCount')}
        </button>
      </div>
    </AdmCard>
  );
}

function BarsCard({ v }: { v: TreasuryView }) {
  return (
    <AdmCard titleId="trs-b" title={t('admin.treasury.bars')} flushTable>
      <table className="adm-tbl adm-trs__bars" aria-label={t('admin.treasury.bars')}>
        <thead>
          <tr>
            <th scope="col">{t('admin.treasury.barSize')}</th>
            <th scope="col" className="adm-tbl__end">
              {t('admin.treasury.barFree')}
            </th>
            <th scope="col" className="adm-tbl__end">
              {t('admin.treasury.barReserved')}
            </th>
          </tr>
        </thead>
        <tbody>
          {v.deliveryBars.map((b) => (
            <tr key={b.sizeMg}>
              <td>{`${gramsShort(b.sizeMg)} ${t('admin.treasury.grams')}`}</td>
              <td className="adm-tbl__end">
                {b.free === 0 && b.reserved === 0 ? (
                  <span className="adm-trs__none">
                    {fillMessage(t('admin.treasury.barNoneOf'), { n: count(0) })}
                  </span>
                ) : (
                  count(b.free)
                )}
              </td>
              <td className="adm-tbl__end">{count(b.reserved)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {v.deliveryBars.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('common.empty')}</p>
      ) : null}
    </AdmCard>
  );
}

const sessionTitle = (s: SafeSessionView): string =>
  s.note ?? t(`admin.treasury.purpose.${s.purpose}`);
const sessionSub = (s: SafeSessionView, now: string): string =>
  `${when(s.openedAt ?? s.requestedAt, now)} · ${[s.openerName, s.confirmerName].filter((p): p is string => !!p).join(' + ')}`;

function SafeCard({ v, onFlash }: { v: TreasuryView; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const action = useStaffAction(TREASURY_KEY);
  const closed = v.safe.recent.filter((s) => s.state === 'CLOSED');
  return (
    <AdmCard titleId="trs-s" title={t('admin.treasury.safeAccess')}>
      <div className="adm-card__body adm-trs__safe">
        {v.safe.active.map((s) => (
          <div key={s.id} className="adm-trs__log">
            <I.LockIcon size={18} />
            <span className="adm-trs__log-text">
              <span className="adm-trs__log-title">{sessionTitle(s)}</span>
              <span className="adm-caption">
                {sessionSub(s, v.now)} · {t(`admin.treasury.safeState.${s.state}`)}
              </span>
              <span className="adm-actions">
                {s.state === 'AWAITING_CONFIRM' ? (
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary adm-btn--sm"
                    disabled={action.busy}
                    onClick={async () => {
                      if ((await action.run(`/v1/staff/safe/${s.id}/confirm`)) !== null)
                        onFlash(t('admin.treasury.safeOpened'));
                    }}
                  >
                    {rule('admin.treasury.safeConfirm')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="adm-btn adm-btn--secondary adm-btn--sm"
                  disabled={action.busy}
                  onClick={async () => {
                    if ((await action.run(`/v1/staff/safe/${s.id}/close`)) !== null)
                      onFlash(t('admin.treasury.safeClosed'));
                  }}
                >
                  {t(
                    s.state === 'AWAITING_CONFIRM'
                      ? 'admin.treasury.safeCancel'
                      : 'admin.treasury.safeClose',
                  )}
                </button>
              </span>
            </span>
          </div>
        ))}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
        {closed.map((s) => (
          <div key={s.id} className="adm-trs__log">
            <I.LockIcon size={18} />
            <span className="adm-trs__log-text">
              <span className="adm-trs__log-title">{sessionTitle(s)}</span>
              <span className="adm-caption">{sessionSub(s, v.now)}</span>
            </span>
          </div>
        ))}
        {v.safe.active.length === 0 && closed.length === 0 ? (
          <p className="adm-empty">{t('admin.treasury.safeEmpty')}</p>
        ) : null}
        <p className="adm-caption adm-trs__note">{rule('admin.treasury.safeNote')}</p>
      </div>
    </AdmCard>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {label}
      </label>
      {children}
      {hint ? <p className="adm-field__hint">{hint}</p> : null}
    </div>
  );
}

function TextInput({
  id,
  label,
  value,
  onChange,
  ltr,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  ltr?: boolean;
  hint?: string;
}) {
  return (
    <Field id={id} label={label} {...(hint ? { hint } : {})}>
      <div className="adm-inp">
        <input
          id={id}
          dir={ltr ? 'ltr' : undefined}
          inputMode={ltr ? 'numeric' : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </Field>
  );
}

function TextArea({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field id={id} label={label}>
      <textarea
        id={id}
        className="adm-textarea"
        rows={2}
        maxLength={500}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

function SessionPick({
  sessions,
  now,
  value,
  onChange,
  onRequest,
}: {
  sessions: SafeSessionView[];
  now: string;
  value: string;
  onChange: (id: string) => void;
  onRequest: () => void;
}) {
  const rule = useRuleText();
  if (sessions.length === 0) {
    return (
      <div className="adm-trs__nosession">
        <Alert tone="warning" title={rule('admin.treasury.noOpenSession')} />
        <button
          type="button"
          className="adm-btn adm-btn--secondary adm-btn--sm"
          onClick={onRequest}
        >
          {t('admin.treasury.safeRequest')}
        </button>
      </div>
    );
  }
  return (
    <Field id="trs-session" label={t('admin.treasury.form.session')}>
      <div className="adm-inp">
        <select id="trs-session" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t('admin.treasury.form.pickSession')}</option>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {`${sessionTitle(s)} · ${sessionSub(s, now)}`}
            </option>
          ))}
        </select>
      </div>
    </Field>
  );
}

function FormDialog({
  title,
  confirm,
  valid,
  busy,
  error,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  confirm: string;
  valid: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={title}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={busy || !valid}
            onClick={onSubmit}
          >
            {confirm}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        {children}
        {error ? <Alert tone="danger" title={error} /> : null}
      </div>
    </Dialog>
  );
}

const INTAKE_KINDS = ['MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'HEDGE_IN_TRANSIT'] as const;

function IntakeDialog({
  v,
  onClose,
  onRequest,
  onDone,
}: {
  v: TreasuryView;
  onClose: () => void;
  onRequest: () => void;
  onDone: () => void;
}) {
  const action = useStaffAction(TREASURY_KEY);
  const [kind, setKind] = useState<(typeof INTAKE_KINDS)[number]>('MELTED');
  const [inTransit, setInTransit] = useState(false);
  const [weight, setWeight] = useState('');
  const [purity, setPurity] = useState('');
  const [assay, setAssay] = useState('');
  const [lab, setLab] = useState('');
  const [seal, setSeal] = useState('');
  const [coins, setCoins] = useState('');
  const [location, setLocation] = useState('');
  const [session, setSession] = useState('');
  const coin = kind === 'COIN_BATCH';
  const transit = !coin && (inTransit || kind === 'HEDGE_IN_TRANSIT');
  const sessions = v.safe.active.filter((s) => s.state === 'OPEN' && s.purpose === 'INTAKE');
  const body: Record<string, string> = {
    kind,
    status: transit ? 'IN_TRANSIT' : 'FREE',
    location: location.trim(),
  };
  if (coin) Object.assign(body, { coinCount: coins, sealNumber: seal.trim() });
  else
    Object.assign(
      body,
      { scaleWeightMg: weight },
      purity ? { purityPpt: purity } : {},
      assay.trim() ? { assayCode: assay.trim() } : {},
      lab.trim() ? { lab: lab.trim() } : {},
    );
  if (!transit) body['safeSessionId'] = session;
  const valid =
    location.trim() !== '' &&
    (coin
      ? coins !== '' && seal.trim() !== '' && session !== ''
      : weight !== '' && (transit || (purity !== '' && assay.trim() !== '' && session !== '')));
  return (
    <FormDialog
      title={t('admin.treasury.intake')}
      confirm={t('admin.treasury.intakeSubmit')}
      valid={valid}
      busy={action.busy}
      error={action.error}
      onClose={onClose}
      onSubmit={async () => {
        if ((await action.run('/v1/staff/inventory/pieces', body)) === null) return;
        onClose();
        onDone();
      }}
    >
      <Field id="trs-kind" label={t('admin.treasury.form.kind')}>
        <div className="adm-inp">
          <select
            id="trs-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            {INTAKE_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`admin.treasury.kind.${k}`)}
              </option>
            ))}
          </select>
        </div>
      </Field>
      {coin ? (
        <>
          <TextInput
            id="trs-coins"
            label={t('admin.treasury.form.coinCount')}
            value={coins}
            onChange={(x) => setCoins(digitsOnly(x))}
            ltr
          />
          <TextInput
            id="trs-seal"
            label={t('admin.treasury.seal')}
            value={seal}
            onChange={setSeal}
            ltr
          />
        </>
      ) : (
        <>
          {kind !== 'HEDGE_IN_TRANSIT' ? (
            <label className="adm-trs__check">
              <input
                type="checkbox"
                checked={inTransit}
                onChange={(e) => setInTransit(e.target.checked)}
              />
              <span>{t('admin.treasury.form.inTransit')}</span>
            </label>
          ) : null}
          <TextInput
            id="trs-weight"
            label={t('admin.treasury.form.weightMg')}
            value={weight}
            onChange={(x) => setWeight(digitsOnly(x))}
            ltr
          />
          {transit ? null : (
            <>
              <TextInput
                id="trs-purity"
                label={t('admin.treasury.form.purity')}
                value={purity}
                onChange={(x) => setPurity(digitsOnly(x))}
                ltr
              />
              <TextInput
                id="trs-assay"
                label={t('admin.treasury.assay')}
                value={assay}
                onChange={setAssay}
                ltr
              />
              <TextInput
                id="trs-lab"
                label={t('admin.treasury.lab')}
                value={lab}
                onChange={setLab}
              />
            </>
          )}
        </>
      )}
      <TextInput
        id="trs-location"
        label={t('admin.treasury.form.location')}
        value={location}
        onChange={setLocation}
      />
      {transit ? null : (
        <SessionPick
          sessions={sessions}
          now={v.now}
          value={session}
          onChange={setSession}
          onRequest={onRequest}
        />
      )}
      <p className="adm-field__hint">{t('admin.treasury.form.serverComputes')}</p>
    </FormDialog>
  );
}

function CountDialog({
  v,
  onClose,
  onRequest,
  onFlash,
}: {
  v: TreasuryView;
  onClose: () => void;
  onRequest: () => void;
  onFlash: (m: string) => void;
}) {
  const rule = useRuleText();
  const action = useStaffAction(TREASURY_KEY);
  const [session, setSession] = useState('');
  const [goldMg, setGoldMg] = useState('');
  const [coins, setCoins] = useState('');
  const active = v.activeCount;
  if (active) {
    const counted = `${gramsText(active.goldMgCounted ?? '0')} · ${count(active.coinsCounted ?? '0')} ${t('admin.treasury.coin')}`;
    return (
      <Dialog
        isOpen
        onOpenChange={(o) => (o ? undefined : onClose())}
        role="alertdialog"
        className="adm-dlg"
        title={t('admin.treasury.todayCount')}
        footer={
          <>
            <button
              type="button"
              className="adm-btn adm-btn--danger-soft"
              disabled={action.busy}
              onClick={async () => {
                if ((await action.run(`/v1/staff/vault-counts/${active.id}/cancel`)) === null)
                  return;
                onClose();
                onFlash(t('admin.treasury.count.cancelled'));
              }}
            >
              {t('admin.treasury.count.cancel')}
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={action.busy}
              onClick={async () => {
                if ((await action.run(`/v1/staff/vault-counts/${active.id}/confirm`)) === null)
                  return;
                onClose();
                onFlash(t('admin.treasury.count.confirmed'));
              }}
            >
              {t('admin.treasury.count.confirm')}
            </button>
          </>
        }
      >
        <div className="adm-dlg__body">
          <p className="adm-dlg__text">
            {fillMessage(rule('admin.treasury.count.awaitingText'), {
              counted,
              name: active.starterName ?? '—',
            })}
          </p>
          {action.error ? <Alert tone="danger" title={action.error} /> : null}
        </div>
      </Dialog>
    );
  }
  const sessions = v.safe.active.filter((s) => s.state === 'OPEN' && s.purpose === 'COUNT');
  return (
    <FormDialog
      title={t('admin.treasury.startCount')}
      confirm={t('admin.treasury.count.submit')}
      valid={session !== '' && goldMg !== '' && coins !== ''}
      busy={action.busy}
      error={action.error}
      onClose={onClose}
      onSubmit={async () => {
        if (
          (await action.run('/v1/staff/vault-counts', {
            safeSessionId: session,
            goldMgCounted: goldMg,
            coinsCounted: coins,
          })) === null
        )
          return;
        onClose();
        onFlash(rule('admin.treasury.count.started'));
      }}
    >
      <p className="adm-dlg__text">{t('admin.treasury.count.hint')}</p>
      <SessionPick
        sessions={sessions}
        now={v.now}
        value={session}
        onChange={setSession}
        onRequest={onRequest}
      />
      <TextInput
        id="trs-gold"
        label={t('admin.treasury.count.goldMg')}
        value={goldMg}
        onChange={(x) => setGoldMg(digitsOnly(x))}
        ltr
      />
      <TextInput
        id="trs-cc"
        label={t('admin.treasury.count.coins')}
        value={coins}
        onChange={(x) => setCoins(digitsOnly(x))}
        ltr
      />
    </FormDialog>
  );
}

function SafeRequestDialog({
  initial,
  onClose,
  onDone,
}: {
  initial: SafePurpose;
  onClose: () => void;
  onDone: () => void;
}) {
  const rule = useRuleText();
  const action = useStaffAction(TREASURY_KEY);
  const [purpose, setPurpose] = useState<SafePurpose>(initial);
  const [note, setNote] = useState('');
  return (
    <FormDialog
      title={t('admin.treasury.safeRequest')}
      confirm={t('admin.treasury.safeRequestShort')}
      valid
      busy={action.busy}
      error={action.error}
      onClose={onClose}
      onSubmit={async () => {
        if (
          (await action.run('/v1/staff/safe/open', {
            purpose,
            ...(note.trim() ? { note: note.trim() } : {}),
          })) === null
        )
          return;
        onClose();
        onDone();
      }}
    >
      <fieldset className="adm-reasons">
        <legend className="adm-field__label">{t('admin.treasury.safePurpose')}</legend>
        {SAFE_PURPOSES.map((p) => (
          <label key={p} className="adm-reason">
            <input
              type="radio"
              name="safe-purpose"
              checked={purpose === p}
              onChange={() => setPurpose(p)}
            />
            <span>{tDynamic(`admin.treasury.purpose.${p}`)}</span>
          </label>
        ))}
      </fieldset>
      <TextArea
        id="safe-note"
        label={t('admin.treasury.safeNoteLabel')}
        value={note}
        onChange={setNote}
      />
      <p className="adm-field__hint">{rule('admin.treasury.safeNote')}</p>
    </FormDialog>
  );
}
