import {
  reconciliationSourceOf,
  type BankStatementView,
  type BusinessDayDetail,
  type BusinessDayView,
  type CounterpartyPositionView,
  type MatchCandidateView,
  type ReconciliationCaseView,
  type ReconciliationSource,
  type SegregationView,
  type TreasuryTransferView,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatDayLabel,
  formatGramsGrouped,
  formatTehranJalali,
  formatTomanFromRial,
  normaliseDigits,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { sentOrApplied, useRuleText } from '../two-person.js';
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
import { DayBalanceDialog } from './day-balance.js';
import { Glance } from './orders.js';

/** Every reconciliation query sits under this prefix, so any action refreshes the whole screen. */
const KEY = ['staff-reconcile'] as const;
type Unit = 'IRR' | 'XAU750_MG' | 'EMAMI_PC';

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const dayDate = (date: string): Date => new Date(`${date}T12:00:00+03:30`);
/** A business date (`YYYY-MM-DD`, Asia/Tehran) as a Jalali day, e.g. ۲۳ آبان ۱۴۰۵. */
export const jalaliDay = (date: string): string => formatTehranJalali(dayDate(date), 'd MMMM yyyy');
/** The boards write the day without its year: ۲۳ آبان. */
const shortDay = (date: string): string => formatTehranJalali(dayDate(date), 'd MMMM');
const hm = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
const stamp = (iso: string): string => formatTehranJalali(new Date(iso), 'yyyy/MM/dd HH:mm');
const count = (n: number | string): string => toPersianDigits(n.toString());

/** Today's business date in Tehran, and a date `n` days away (both `YYYY-MM-DD`). */
const tehranToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A signed figure in its unit: Toman from Rial, grams from mg, or whole coins. */
export function quantity(unit: Unit, value: string): string {
  const v = BigInt(value);
  const sign = v < 0n ? '−' : '';
  const abs = v < 0n ? -v : v;
  const body =
    unit === 'IRR'
      ? formatTomanFromRial(abs)
      : unit === 'XAU750_MG'
        ? formatGramsGrouped(abs)
        : toPersianDigits(abs.toString());
  return `${sign}${body} ${tDynamic(`admin.reconcile.unit.${unit}`)}`;
}

const digits = (v: string): string => normaliseDigits(v).replace(/[^0-9-]/g, '');

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ReconcilePage() {
  const rule = useRuleText();
  const days = useStaffQuery<{ days: BusinessDayView[] }>(
    [...KEY, 'days'],
    '/v1/staff/reconciliation/days',
  );
  const [picked, setPicked] = useState<string | null>(null);
  const head = (extra?: ReactNode, actions?: ReactNode) => (
    <AdmPageHead title={t('admin.reconcile')} subtitle={rule('admin.reconcile.intro')} extra={extra}>
      {actions}
    </AdmPageHead>
  );
  if (days.isPending) {
    return (
      <>
        {head()}
        <TableSkeleton />
      </>
    );
  }
  if (days.isError) {
    return (
      <>
        {head()}
        <LoadError error={days.error} />
      </>
    );
  }
  const list = days.data.days;
  if (list.length === 0) {
    return (
      <>
        {head()}
        <Alert tone="info" title={t('admin.reconcile.empty')} />
      </>
    );
  }
  const date =
    picked !== null && list.some((d) => d.businessDate === picked) ? picked : list[0]!.businessDate;
  return <DayScreen key={date} date={date} days={list} onPick={setPicked} head={head} />;
}

function DayScreen({
  date,
  days,
  onPick,
  head,
}: {
  date: string;
  days: BusinessDayView[];
  onPick: (d: string) => void;
  head: (extra?: ReactNode, actions?: ReactNode) => ReactNode;
}) {
  const detail = useStaffQuery<BusinessDayDetail>(
    [...KEY, 'day', date],
    `/v1/staff/reconciliation/days/${date}`,
  );
  const positions = useStaffQuery<{ counterparties: CounterpartyPositionView[] }>(
    [...KEY, 'counterparties', date],
    `/v1/staff/reconciliation/days/${date}/counterparties`,
  );
  const flash = useFlash();
  const yesterday = addDays(tehranToday(), -1);

  const picker = (
    <div className="adm-inp adm-rec__day">
      <select
        aria-label={t('admin.reconcile.day')}
        value={date}
        onChange={(e) => onPick(e.target.value)}
      >
        {days.map((d) => (
          <option key={d.businessDate} value={d.businessDate}>
            {jalaliDay(d.businessDate)}
            {d.businessDate === yesterday ? ` (${t('admin.reconcile.yesterday')})` : ''}
          </option>
        ))}
      </select>
    </div>
  );

  if (detail.isPending || detail.isError) {
    return (
      <>
        {head(undefined, picker)}
        {detail.isPending ? <TableSkeleton /> : <LoadError error={detail.error} />}
      </>
    );
  }
  const d = detail.data;
  const cards = sourceCards(d);
  const reconciled = cards.filter((c) => c.ok).length;
  const status = (
    <StatusDot tone={reconciled === cards.length ? 'success' : 'warning'}>
      {fillMessage(t('admin.reconcile.headStatus'), { day: shortDay(date), n: count(reconciled) })}
    </StatusDot>
  );
  return (
    <>
      {head(status, <HeadActions date={date} detail={d} picker={picker} onFlash={flash.show} />)}
      <div className="adm-rec__cards">
        <BankCard detail={d} ok={cards[0]!.ok} />
        <VaultCard detail={d} unit="XAU750_MG" ok={cards[1]!.ok} />
        <VaultCard detail={d} unit="EMAMI_PC" ok={cards[2]!.ok} />
        <CounterpartyCard
          ok={cards[3]!.ok}
          positions={positions.data?.counterparties}
          loading={positions.isPending}
        />
      </div>
      <div className="adm-rec__grid">
        <div className="adm-rec__stack">
          <OpenCases
            detail={d}
            date={date}
            positions={positions.data?.counterparties ?? []}
            onFlash={flash.show}
          />
          <PastDays days={days.filter((x) => x.businessDate < date)} onPick={onPick} />
        </div>
        <StatementsCard day={d.day} onFlash={flash.show} />
      </div>
      <Flash message={flash.message} />
    </>
  );
}

function HeadActions({
  date,
  detail,
  picker,
  onFlash,
}: {
  date: string;
  detail: BusinessDayDetail;
  picker: ReactNode;
  onFlash: (m: string) => void;
}) {
  const rule = useRuleText();
  const close = useStaffAction(KEY);
  const [confirming, setConfirming] = useState(false);
  const closable = detail.day.state === 'RECONCILED';
  const blocked = !closable && detail.day.state === 'OPEN';
  return (
    <>
      {picker}
      <button
        type="button"
        className="adm-btn adm-btn--primary"
        disabled={!closable}
        title={blocked ? t('admin.reconcile.closeDayBlocked') : undefined}
        onClick={() => setConfirming(true)}
      >
        <I.LockIcon size={18} />
        {t('admin.reconcile.closeDay')}
      </button>
      {blocked ? <span className="sg-sr-only">{t('admin.reconcile.closeDayBlocked')}</span> : null}
      {confirming ? (
        <ActionDialog
          title={`${t('admin.reconcile.closeDay')} · ${jalaliDay(date)}`}
          text={rule('admin.reconcile.closeDayHint')}
          confirm={t('admin.reconcile.closeDay')}
          busy={close.busy}
          error={close.error}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            const res = await close.run(`/v1/staff/reconciliation/days/${date}/close`);
            if (res === null) return false;
            onFlash(sentOrApplied(res, 'admin.reconcile.sentForApproval'));
            return true;
          }}
        />
      ) : null}
    </>
  );
}

/** One dialog shape for every reconciliation action: optional text, fields, confirm. */
function ActionDialog({
  title,
  text,
  confirm,
  busy,
  error,
  canConfirm = true,
  danger = false,
  children,
  onClose,
  onConfirm,
}: {
  title: string;
  text?: string;
  confirm: string;
  busy: boolean;
  error: string | null;
  canConfirm?: boolean;
  danger?: boolean;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: () => Promise<boolean>;
}) {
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
          <button
            type="button"
            className={`adm-btn ${danger ? 'adm-btn--danger' : 'adm-btn--primary'}`}
            disabled={busy || !canConfirm}
            onClick={() => void onConfirm().then((ok) => ok && onClose())}
          >
            {confirm}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        {text ? <p className="adm-dlg__text">{text}</p> : null}
        {children}
        {error ? <Alert tone="danger" title={error} /> : null}
      </div>
    </Dialog>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {label}
      </label>
      <div className="adm-inp">{children}</div>
    </div>
  );
}

function NoteField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {t('admin.reconcile.note')}
      </label>
      <textarea
        id={id}
        className="adm-textarea"
        rows={2}
        maxLength={500}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Source cards
// ---------------------------------------------------------------------------

const liveOf = (d: BusinessDayDetail): ReconciliationCaseView[] =>
  d.cases.filter((c) => c.state !== 'RESOLVED');
const liveIn = (d: BusinessDayDetail, source: ReconciliationSource): number =>
  liveOf(d).filter((c) => reconciliationSourceOf(c.kind) === source).length;

/** The design's four cards: bank, gold count, coin count, counterparties. */
function sourceCards(d: BusinessDayDetail): Array<{ ok: boolean }> {
  const countMissing = liveOf(d).some((c) => c.kind === 'VAULT_COUNT_MISSING');
  const vaultOk = (unit: Unit): boolean => {
    const c = d.vault.count;
    if (!c) return !countMissing;
    return unit === 'XAU750_MG'
      ? c.goldMgCounted === c.goldMgLedger
      : c.coinsCounted === c.coinsLedger;
  };
  return [
    { ok: d.snapshot !== null && liveIn(d, 'bank') === 0 },
    { ok: vaultOk('XAU750_MG') },
    { ok: vaultOk('EMAMI_PC') },
    { ok: liveIn(d, 'counterparties') === 0 },
  ];
}

function SourceCard({
  id,
  title,
  tone,
  status,
  children,
}: {
  id: string;
  title: string;
  tone: StatusDotTone;
  status: string;
  children: ReactNode;
}) {
  return (
    <AdmCard titleId={id} title={title} actions={<StatusDot tone={tone}>{status}</StatusDot>}>
      <div className="adm-card__body adm-rec__body">
        <dl className="adm-glance">{children}</dl>
      </div>
    </AdmCard>
  );
}

const okStatus = (ok: boolean) => ({
  tone: (ok ? 'success' : 'danger') as StatusDotTone,
  status: ok ? t('admin.reconcile.matched') : t('admin.reconcile.mismatch'),
});

function Difference({ unit, value, suffix }: { unit: Unit; value: bigint; suffix?: string }) {
  return (
    <span className={value === 0n ? 'adm-rec__ok' : 'adm-rec__bad'}>
      {quantity(unit, value.toString())}
      {suffix ? ` · ${suffix}` : ''}
    </span>
  );
}

function BankCard({ detail, ok }: { detail: BusinessDayDetail; ok: boolean }) {
  const s = detail.snapshot;
  return (
    <SourceCard id="rec-bank" title={t('admin.reconcile.card.bank')} {...okStatus(ok)}>
      {s ? (
        <>
          <Glance label={t('admin.reconcile.liabilities')}>
            {formatTomanFromRial(s.customerLiabilitiesIrr)}
          </Glance>
          <Glance label={t('admin.reconcile.customerFundsBank')}>
            {formatTomanFromRial(s.customerFundsBankIrr)}
          </Glance>
          <Glance label={t('admin.reconcile.difference')}>
            <Difference unit="IRR" value={BigInt(s.segregationGapIrr)} />
          </Glance>
        </>
      ) : (
        <Glance label={t('admin.reconcile.liabilities')}>{t('admin.reconcile.noSnapshot')}</Glance>
      )}
    </SourceCard>
  );
}

function VaultCard({
  detail,
  unit,
  ok,
}: {
  detail: BusinessDayDetail;
  unit: 'XAU750_MG' | 'EMAMI_PC';
  ok: boolean;
}) {
  const c = detail.vault.count;
  const gold = unit === 'XAU750_MG';
  const id = gold ? 'rec-gold' : 'rec-coins';
  const title = gold ? t('admin.reconcile.card.gold') : t('admin.reconcile.card.coins');
  if (!c) {
    const missing = liveOf(detail).some((x) => x.kind === 'VAULT_COUNT_MISSING');
    const ledger = gold ? detail.vault.goldLedgerMg : detail.vault.coinsLedger;
    return (
      <SourceCard
        id={id}
        title={title}
        tone={missing ? 'danger' : 'neutral'}
        status={missing ? t('admin.reconcile.noCount') : t('admin.reconcile.notDue')}
      >
        {ledger !== null ? (
          <Glance label={t('admin.reconcile.perLedger')}>{quantity(unit, ledger)}</Glance>
        ) : null}
      </SourceCard>
    );
  }
  const ledger = gold ? c.goldMgLedger : c.coinsLedger;
  const counted = gold ? c.goldMgCounted : c.coinsCounted;
  return (
    <SourceCard id={id} title={title} {...okStatus(ok)}>
      <Glance label={t('admin.reconcile.perLedger')}>{quantity(unit, ledger)}</Glance>
      <Glance label={`${t('admin.reconcile.counted')} ${hm(c.completedAt)}`}>
        {quantity(unit, counted)}
      </Glance>
      <Glance label={t('admin.reconcile.difference')}>
        <Difference unit={unit} value={BigInt(counted) - BigInt(ledger)} />
      </Glance>
    </SourceCard>
  );
}

/** The counterparties card sums every partner's position per unit (gold first). */
function CounterpartyCard({
  ok,
  positions,
  loading,
}: {
  ok: boolean;
  positions: CounterpartyPositionView[] | undefined;
  loading: boolean;
}) {
  const units = (['XAU750_MG', 'EMAMI_PC', 'IRR'] as const).filter((u) =>
    positions?.some((p) => p.unit === u),
  );
  return (
    <SourceCard id="rec-cp" title={t('admin.reconcile.card.counterparties')} {...okStatus(ok)}>
      {loading ? <Glance label={t('admin.reconcile.perLedger')}>…</Glance> : null}
      {positions && positions.length === 0 ? (
        <Glance label={t('admin.reconcile.perLedger')}>
          {t('admin.reconcile.noCounterparties')}
        </Glance>
      ) : null}
      {units.map((u) => {
        const rows = positions!.filter((p) => p.unit === u);
        const derived = rows.reduce((s, p) => s + BigInt(p.derivedNet), 0n);
        const allStated = rows.every((p) => p.statedNet !== null);
        const stated = rows.reduce((s, p) => s + BigInt(p.statedNet ?? '0'), 0n);
        const off = rows.filter((p) => p.differenceNet !== null && p.differenceNet !== '0');
        const diff = rows.reduce((s, p) => s + BigInt(p.differenceNet ?? '0'), 0n);
        const abs = derived < 0n ? -derived : derived;
        return (
          <div key={u} className="adm-rec__unit">
            <Glance
              label={t('admin.reconcile.perLedger')}
            >{`${quantity(u, abs.toString())} ${derived >= 0n ? t('admin.reconcile.owedToUs') : t('admin.reconcile.weOwe')}`}</Glance>
            <Glance label={t('admin.reconcile.counterpartyStatement')}>
              {allStated ? quantity(u, stated.toString()) : t('admin.reconcile.notStated')}
            </Glance>
            <Glance label={t('admin.reconcile.difference')}>
              <Difference
                unit={u}
                value={diff}
                {...(off.length === 1 ? { suffix: off[0]!.counterpartyName } : {})}
              />
            </Glance>
          </div>
        );
      })}
    </SourceCard>
  );
}

// ---------------------------------------------------------------------------
// Open cases
// ---------------------------------------------------------------------------

function caseTitle(c: ReconciliationCaseView): string {
  const s = c.subject;
  const base = tDynamic(`admin.reconcile.kind.${c.kind}`);
  if (c.kind === 'BANK_UNMATCHED_JOURNAL' && s.journalType)
    return `${tDynamic(`admin.reconcile.journal.${s.journalType}`)} ${base}`;
  // `HAND-…` is our own label for a line mobile banking showed without a number (P6-63)
  if (c.kind === 'BANK_UNMATCHED_LINE' && s.trackingNumber && !s.trackingNumber.startsWith('HAND-'))
    return `${base} · ${toPersianDigits(s.trackingNumber)}`;
  if (s.counterpartyName) return `${base} · ${s.counterpartyName}`;
  if (s.iban) return `${base} · ${s.iban}`;
  return base;
}

function caseNote(c: ReconciliationCaseView): string | null {
  if (c.state === 'CARRIED_FORWARD' && c.carriedUntil) {
    const until = `${t('admin.reconcile.carriedUntil')} ${jalaliDay(c.carriedUntil)}`;
    return [until, c.overdue ? t('admin.reconcile.overdue') : null, c.note]
      .filter(Boolean)
      .join(' · ');
  }
  return c.note;
}

function OpenCases({
  detail,
  date,
  positions,
  onFlash,
}: {
  detail: BusinessDayDetail;
  date: string;
  positions: CounterpartyPositionView[];
  onFlash: (m: string) => void;
}) {
  const run = useStaffAction(KEY);
  const live = liveOf(detail);
  const b = detail.blocking;
  const others = [
    ['overdueCarried', b.overdueCarried],
    ['ledgerFindings', b.ledgerFindings],
    ['inventoryItems', b.inventoryItems],
  ] as const;
  return (
    <AdmCard
      titleId="rec-cases"
      title={t('admin.reconcile.openCases')}
      flushTable
      {...(detail.day.state !== 'CLOSED'
        ? {
            actions: (
              <button
                type="button"
                className="adm-btn adm-btn--ghost adm-btn--sm adm-rec__run"
                disabled={run.busy}
                onClick={() => void run.run(`/v1/staff/reconciliation/days/${date}/run`)}
              >
                <I.RotateIcon size={16} />
                {t('admin.reconcile.run')}
              </button>
            ),
          }
        : {})}
    >
      {run.error ? (
        <div className="adm-card__body">
          <Alert tone="danger" title={run.error} />
        </div>
      ) : null}
      {live.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.reconcile.noOpenCases')}</p>
      ) : (
        <div className="adm-hscroll">
          <table className="adm-tbl adm-rec__cases" aria-label={t('admin.reconcile.openCases')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.reconcile.col.item')}</th>
                <th scope="col">{t('admin.reconcile.col.source')}</th>
                <th scope="col">{t('admin.reconcile.col.amount')}</th>
                <th scope="col">{t('admin.reconcile.col.action')}</th>
              </tr>
            </thead>
            <tbody>
              {live.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="adm-who">
                      <span className="adm-who__name">{caseTitle(c)}</span>
                      {caseNote(c) ? <span className="adm-who__sub">{caseNote(c)}</span> : null}
                    </span>
                  </td>
                  <td>{tDynamic(`admin.reconcile.source.${reconciliationSourceOf(c.kind)}`)}</td>
                  <td>{c.amount === '0' ? '—' : quantity(c.unit, c.amount)}</td>
                  <td>
                    <CaseActions c={c} date={date} positions={positions} onFlash={onFlash} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {others.some(([, n]) => n > 0) ? (
        <div className="adm-card__body">
          <Alert tone="warning" title={t('admin.reconcile.otherBlockers')}>
            {others
              .filter(([, n]) => n > 0)
              .map(([k, n]) => `${toPersianDigits(n)} ${tDynamic(`admin.reconcile.blocker.${k}`)}`)
              .join(' · ')}
          </Alert>
        </div>
      ) : null}
    </AdmCard>
  );
}

type Act = 'balance' | 'correct' | 'match' | 'carry' | 'transfer' | 'statement';

function CaseActions({
  c,
  date,
  positions,
  onFlash,
}: {
  c: ReconciliationCaseView;
  date: string;
  positions: CounterpartyPositionView[];
  onFlash: (m: string) => void;
}) {
  const [open, setOpen] = useState<Act | null>(null);
  const unattributed = c.refKey.startsWith('unattributed:');
  const acts: Act[] = [];
  if (c.kind === 'BANK_STATEMENT_MISSING') acts.push('balance');
  if (c.kind === 'BANK_UNMATCHED_LINE' || c.kind === 'BANK_BALANCE_DIFF') acts.push('correct');
  if (c.kind === 'BANK_UNMATCHED_LINE') acts.push('match');
  if (c.kind === 'SEGREGATION_SHORTFALL' || c.kind === 'SEGREGATION_EXCESS') acts.push('transfer');
  if (
    (c.kind === 'COUNTERPARTY_STATEMENT_MISSING' || c.kind === 'COUNTERPARTY_DIFF') &&
    positions.length > 0
  )
    acts.push('statement');
  if (
    (c.kind === 'BANK_UNMATCHED_LINE' ||
      c.kind === 'BANK_UNMATCHED_JOURNAL' ||
      c.kind === 'COUNTERPARTY_DIFF') &&
    !unattributed
  )
    acts.push('carry');
  const hint = unattributed
    ? 'admin.reconcile.hint.unattributed'
    : `admin.reconcile.hint.${c.kind}`;
  const sent = (res: Record<string, unknown>) =>
    onFlash(sentOrApplied(res, 'admin.reconcile.sentForApproval'));
  const close = () => setOpen(null);
  return (
    <div className="adm-rec__acts">
      {acts.map((a) => (
        <button
          key={a}
          type="button"
          className="adm-btn adm-btn--secondary adm-btn--sm"
          onClick={() => setOpen(a)}
        >
          {a === 'statement'
            ? t('admin.reconcile.enterStatement')
            : a === 'balance'
              ? t('admin.balance.open')
              : tDynamic(`admin.reconcile.action.${a}`)}
        </button>
      ))}
      {acts.length === 0 && tDynamic(hint) !== hint ? (
        <span className="adm-caption">{tDynamic(hint)}</span>
      ) : null}
      {open === 'balance' ? (
        <DayBalanceDialog
          date={date}
          dayLabel={jalaliDay(date)}
          iban={c.subject.iban ?? c.refKey}
          onClose={close}
          onDone={() => onFlash(t('admin.balance.saved'))}
        />
      ) : null}
      {open === 'correct' ? <CorrectDialog c={c} onClose={close} onDone={sent} /> : null}
      {open === 'match' ? <MatchDialog c={c} onClose={close} /> : null}
      {open === 'carry' ? <CarryDialog c={c} onClose={close} onDone={sent} /> : null}
      {open === 'transfer' ? <TransferDialog c={c} onClose={close} /> : null}
      {open === 'statement' ? (
        <StatementDialog c={c} date={date} positions={positions} onClose={close} />
      ) : null}
    </div>
  );
}

function CorrectDialog({
  c,
  onClose,
  onDone,
}: {
  c: ReconciliationCaseView;
  onClose: () => void;
  onDone: (res: Record<string, unknown>) => void;
}) {
  const rule = useRuleText();
  const action = useStaffAction(KEY);
  const moneyIn = BigInt(c.amount) > 0n;
  const [counter, setCounter] = useState<'suspense' | 'expenses'>(
    moneyIn ? 'suspense' : 'expenses',
  );
  const [note, setNote] = useState('');
  return (
    <ActionDialog
      title={`${t('admin.reconcile.action.correct')} · ${quantity(c.unit, c.amount)}`}
      text={rule('admin.reconcile.correctHint')}
      confirm={t('admin.reconcile.action.correct')}
      busy={action.busy}
      error={action.error}
      canConfirm={note.trim() !== ''}
      onClose={onClose}
      onConfirm={async () => {
        const res = await action.run(`/v1/staff/reconciliation/cases/${c.id}/correct`, {
          counterAccount: counter,
          note: note.trim(),
        });
        if (res === null) return false;
        onDone(res);
        return true;
      }}
    >
      <Field id="rec-counter" label={t('admin.reconcile.counter')}>
        <select
          id="rec-counter"
          value={counter}
          onChange={(e) => setCounter(e.target.value as 'suspense' | 'expenses')}
        >
          <option value="suspense">{t('admin.reconcile.counter.suspense')}</option>
          {moneyIn ? null : (
            <option value="expenses">{t('admin.reconcile.counter.expenses')}</option>
          )}
        </select>
      </Field>
      <NoteField id="rec-cnote" value={note} onChange={setNote} />
    </ActionDialog>
  );
}

function MatchDialog({ c, onClose }: { c: ReconciliationCaseView; onClose: () => void }) {
  const action = useStaffAction(KEY);
  const [pick, setPick] = useState<MatchCandidateView | null>(null);
  return (
    <ActionDialog
      title={`${t('admin.reconcile.action.match')} · ${caseTitle(c)}`}
      text={quantity(c.unit, c.amount)}
      confirm={t('admin.reconcile.action.match')}
      busy={action.busy}
      error={action.error}
      canConfirm={pick !== null}
      onClose={onClose}
      onConfirm={async () =>
        pick !== null &&
        (await action.run(`/v1/staff/reconciliation/cases/${c.id}/match`, {
          lineId: c.refKey,
          movement: { kind: pick.kind, id: pick.id },
        })) !== null
      }
    >
      <MatchCandidates caseId={c.id} pick={pick} onPick={setPick} />
    </ActionDialog>
  );
}

function MatchCandidates({
  caseId,
  pick,
  onPick,
}: {
  caseId: string;
  pick: MatchCandidateView | null;
  onPick: (m: MatchCandidateView) => void;
}) {
  const q = useStaffQuery<{ candidates: MatchCandidateView[] }>(
    [...KEY, 'candidates', caseId],
    `/v1/staff/reconciliation/cases/${caseId}/match-candidates`,
  );
  if (q.isPending) return <TableSkeleton />;
  if (q.isError) return <LoadError error={q.error} />;
  if (q.data.candidates.length === 0)
    return <p className="adm-dlg__text">{t('admin.reconcile.noCandidates')}</p>;
  return (
    <fieldset className="adm-rec__choices">
      {q.data.candidates.map((m) => (
        <label key={`${m.kind}:${m.id}`} className="adm-rec__choice">
          <input
            type="radio"
            name={`match-${caseId}`}
            checked={pick?.id === m.id}
            onChange={() => onPick(m)}
          />
          <span>
            {tDynamic(`admin.reconcile.movement.${m.kind}`)} · {quantity('IRR', m.amountIrr)} ·{' '}
            {stamp(m.postedAt)}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function CarryDialog({
  c,
  onClose,
  onDone,
}: {
  c: ReconciliationCaseView;
  onClose: () => void;
  onDone: (res: Record<string, unknown>) => void;
}) {
  const rule = useRuleText();
  const action = useStaffAction(KEY);
  const options = [1, 2, 3].map((n) => addDays(c.businessDate, n));
  const [until, setUntil] = useState(options[0]!);
  const [note, setNote] = useState('');
  return (
    <ActionDialog
      title={`${t('admin.reconcile.action.carry')} · ${caseTitle(c)}`}
      text={rule('admin.reconcile.closeDayHint')}
      confirm={t('admin.reconcile.action.carry')}
      busy={action.busy}
      error={action.error}
      canConfirm={note.trim() !== ''}
      onClose={onClose}
      onConfirm={async () => {
        const res = await action.run(`/v1/staff/reconciliation/cases/${c.id}/carry-forward`, {
          expectedBy: until,
          note: note.trim(),
        });
        if (res === null) return false;
        onDone(res);
        return true;
      }}
    >
      <Field id="rec-until" label={t('admin.reconcile.expectedBy')}>
        <select id="rec-until" value={until} onChange={(e) => setUntil(e.target.value)}>
          {options.map((d) => (
            <option key={d} value={d}>
              {jalaliDay(d)}
            </option>
          ))}
        </select>
      </Field>
      <NoteField id="rec-carry-note" value={note} onChange={setNote} />
    </ActionDialog>
  );
}

function TransferDialog({ c, onClose }: { c: ReconciliationCaseView; onClose: () => void }) {
  const action = useStaffAction(KEY);
  const transfers = useStaffQuery<{ transfers: TreasuryTransferView[] }>(
    [...KEY, 'transfers'],
    '/v1/staff/treasury/transfers?state=EXECUTED',
  );
  const direction =
    c.kind === 'SEGREGATION_SHORTFALL' ? 'TOP_UP_CUSTOMER_FUNDS' : 'SWEEP_TO_OPERATING';
  const fitting = (transfers.data?.transfers ?? []).filter(
    (x) => x.direction === direction && x.executedAt !== null,
  );
  const [pick, setPick] = useState('');
  return (
    <ActionDialog
      title={`${t('admin.reconcile.action.transfer')} · ${quantity('IRR', c.amount)}`}
      text={tDynamic(`admin.reconcile.kind.${c.kind}`)}
      confirm={t('admin.reconcile.action.transfer')}
      busy={action.busy}
      error={action.error}
      canConfirm={pick !== ''}
      onClose={onClose}
      onConfirm={async () =>
        pick !== '' &&
        (await action.run(`/v1/staff/reconciliation/cases/${c.id}/transfer`, {
          transferId: pick,
        })) !== null
      }
    >
      {fitting.length === 0 ? (
        <p className="adm-dlg__text">{t('admin.reconcile.noTransfers')}</p>
      ) : (
        <Field id="rec-transfer" label={t('admin.reconcile.transferPick')}>
          <select id="rec-transfer" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{t('admin.reconcile.transferPick')}</option>
            {fitting.map((x) => (
              <option key={x.id} value={x.id}>
                {quantity('IRR', x.amountIrr)} · {stamp(x.executedAt!)} ·{' '}
                {toPersianDigits(x.trackingNumber ?? '')}
              </option>
            ))}
          </select>
        </Field>
      )}
    </ActionDialog>
  );
}

function StatementDialog({
  c,
  date,
  positions,
  onClose,
}: {
  c: ReconciliationCaseView;
  date: string;
  positions: CounterpartyPositionView[];
  onClose: () => void;
}) {
  const action = useStaffAction(KEY);
  const first = Math.max(
    0,
    positions.findIndex((p) => p.counterpartyName === c.subject.counterpartyName),
  );
  const [choice, setChoice] = useState(first);
  const [stated, setStated] = useState('');
  const p = positions[Math.min(choice, positions.length - 1)]!;
  const typed = digits(stated);
  // Rial balances are typed in Toman, as the screen shows them; metal in mg, coins as a count
  const value =
    /^-?\d+$/.test(typed) && p.unit === 'IRR' ? (BigInt(typed) * 10n).toString() : typed;
  return (
    <ActionDialog
      title={t('admin.reconcile.enterStatement')}
      text={`${p.counterpartyName} · ${jalaliDay(date)}`}
      confirm={t('admin.reconcile.enterStatement')}
      busy={action.busy}
      error={action.error}
      canConfirm={/^-?\d+$/.test(value)}
      onClose={onClose}
      onConfirm={async () =>
        (await action.run('/v1/staff/counterparty-statements', {
          counterpartyId: p.counterpartyId,
          businessDate: date,
          unit: p.unit,
          statedNet: value,
        })) !== null
      }
    >
      <Field id="rec-cp" label={t('admin.reconcile.counterparty')}>
        <select id="rec-cp" value={choice} onChange={(e) => setChoice(Number(e.target.value))}>
          {positions.map((x, i) => (
            <option key={`${x.counterpartyId}:${x.unit}`} value={i}>
              {x.counterpartyName} · {tDynamic(`admin.reconcile.unit.${x.unit}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id="rec-stated"
        label={`${t('admin.reconcile.statedNet')} · ${tDynamic(`admin.reconcile.inputUnit.${p.unit}`)}`}
      >
        <input
          id="rec-stated"
          dir="ltr"
          inputMode="numeric"
          value={stated}
          onChange={(e) => setStated(e.target.value)}
        />
      </Field>
    </ActionDialog>
  );
}

// ---------------------------------------------------------------------------
// Past days and statements
// ---------------------------------------------------------------------------

function SourceCell({ d, source }: { d: BusinessDayView; source: ReconciliationSource }) {
  const open = d.openBySource[source];
  const resolved = d.resolvedBySource[source];
  if (open > 0)
    return <StatusDot tone="danger">{`${count(open)} ${t('admin.reconcile.mismatch')}`}</StatusDot>;
  if (resolved > 0)
    return (
      <StatusDot tone="neutral">{`${count(resolved)} ${t('admin.reconcile.mismatch')} · ${t('admin.reconcile.closedSuffix')}`}</StatusDot>
    );
  return <StatusDot tone="success">{t('admin.reconcile.cellOk')}</StatusDot>;
}

function PastDays({ days, onPick }: { days: BusinessDayView[]; onPick: (d: string) => void }) {
  return (
    <AdmCard titleId="rec-past" title={t('admin.reconcile.pastDays')} flushTable>
      <div className="adm-hscroll">
        <table className="adm-tbl adm-rec__past" aria-label={t('admin.reconcile.pastDays')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.reconcile.col.day')}</th>
              <th scope="col">{t('admin.reconcile.source.bank')}</th>
              <th scope="col">{t('admin.reconcile.source.vault')}</th>
              <th scope="col">{t('admin.reconcile.source.counterparties')}</th>
              <th scope="col">{t('admin.reconcile.col.checker')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.businessDate}>
                <td>
                  <button
                    type="button"
                    className="adm-rec__daylink"
                    onClick={() => onPick(d.businessDate)}
                  >
                    {shortDay(d.businessDate)}
                  </button>
                </td>
                <td>
                  <SourceCell d={d} source="bank" />
                </td>
                <td>
                  <SourceCell d={d} source="vault" />
                </td>
                <td>
                  <SourceCell d={d} source="counterparties" />
                </td>
                <td>
                  {d.state === 'CLOSED'
                    ? (d.closedByName ?? '—')
                    : tDynamic(`admin.reconcile.state.${d.state}`)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {days.length === 0 ? <p className="adm-empty adm-card__body">{t('common.empty')}</p> : null}
    </AdmCard>
  );
}

function StatementsCard({ day, onFlash }: { day: BusinessDayView; onFlash: (m: string) => void }) {
  const date = day.businessDate;
  const seg = useStaffQuery<{ segregation: SegregationView }>(
    [...KEY, 'segregation'],
    '/v1/staff/treasury/segregation',
  );
  const list = useStaffQuery<{ statements: BankStatementView[] }>(
    [...KEY, 'statements'],
    '/v1/staff/bank-statements',
  );
  const [uploading, setUploading] = useState(false);
  const [balancing, setBalancing] = useState(false);
  if (seg.isPending || list.isPending) return <TableSkeleton />;
  if (seg.isError || list.isError) return <LoadError error={seg.error ?? list.error} />;
  const accounts = [
    ...seg.data.segregation.accounts.customerFunds,
    ...seg.data.segregation.accounts.operating,
  ];
  const now = new Date();
  return (
    <AdmCard titleId="rec-statements" title={t('admin.reconcile.statements')}>
      <div className="adm-card__body adm-rec__body">
        {accounts.map((a) => {
          const latest = list.data.statements
            .filter((s) => s.companyIban === a.iban)
            .sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
          // what was recorded for this day: whoever approves the close compares it with the bank
          const cutoff = Date.parse(day.cutoffTo);
          const ended = list.data.statements.find(
            (s) => s.companyIban === a.iban && Date.parse(s.periodTo) === cutoff,
          );
          return (
            <div key={a.id} className="adm-rec__account">
              {accounts.length > 1 ? <p className="adm-caption">{a.bankNameFa}</p> : null}
              <dl className="adm-glance">
                {ended ? (
                  <Glance label={t('admin.balance.recorded')}>
                    {quantity('IRR', ended.closingBalanceIrr)}
                  </Glance>
                ) : null}
                <Glance label={t('admin.reconcile.lastUpload')}>
                  {latest
                    ? `${formatDayLabel(new Date(latest.createdAt), now)} ${hm(latest.createdAt)} · ${count(latest.lineCount)} ${t('admin.reconcile.rowsUnit')}`
                    : t('admin.reconcile.noStatement')}
                </Glance>
                {latest ? (
                  <>
                    <Glance label={t('admin.reconcile.matchedRows')}>
                      {count(latest.matchedCount)}
                    </Glance>
                    <Glance label={t('admin.reconcile.unmatchedRows')}>
                      {count(latest.lineCount - latest.matchedCount)}
                    </Glance>
                  </>
                ) : null}
              </dl>
            </div>
          );
        })}
        <button
          type="button"
          className="adm-btn adm-btn--primary adm-rec__wide"
          disabled={accounts.length === 0 || day.state === 'CLOSED'}
          onClick={() => setBalancing(true)}
        >
          <I.BankIcon size={18} />
          {t('admin.balance.open')}
        </button>
        <button
          type="button"
          className="adm-btn adm-btn--secondary adm-rec__wide"
          disabled={accounts.length === 0}
          onClick={() => setUploading(true)}
        >
          <I.UploadIcon size={18} />
          {t('admin.reconcile.upload')}
        </button>
      </div>
      {balancing ? (
        <DayBalanceDialog
          date={date}
          dayLabel={jalaliDay(date)}
          onClose={() => setBalancing(false)}
          onDone={() => onFlash(t('admin.balance.saved'))}
        />
      ) : null}
      {uploading ? (
        <UploadDialog
          accounts={accounts}
          onClose={() => setUploading(false)}
          onDone={() => onFlash(t('admin.reconcile.uploaded'))}
        />
      ) : null}
    </AdmCard>
  );
}

function UploadDialog({
  accounts,
  onClose,
  onDone,
}: {
  accounts: Array<{ id: string; bankNameFa: string; iban: string }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const action = useStaffAction(KEY);
  const today = tehranToday();
  const dates = Array.from({ length: 14 }, (_, i) => addDays(today, -i));
  const [iban, setIban] = useState(accounts[0]?.iban ?? '');
  const [from, setFrom] = useState(dates[1]!);
  const [to, setTo] = useState(dates[1]!);
  const [opening, setOpening] = useState('');
  const [closing, setClosing] = useState('');
  const [csv, setCsv] = useState<string | null>(null);
  const valid =
    csv !== null &&
    from <= to &&
    /^-?\d+$/.test(digits(opening)) &&
    /^-?\d+$/.test(digits(closing));
  const dayOptions = dates.map((d) => (
    <option key={d} value={d}>
      {jalaliDay(d)}
    </option>
  ));
  return (
    <ActionDialog
      title={t('admin.reconcile.upload')}
      confirm={t('admin.reconcile.upload')}
      busy={action.busy}
      error={action.error}
      canConfirm={valid}
      onClose={onClose}
      onConfirm={async () => {
        if (!valid) return false;
        const ok =
          (await action.run('/v1/staff/bank-statements', {
            companyIban: iban,
            // a statement covers whole business days: Tehran midnight to Tehran midnight (UTC+03:30, no DST)
            periodFrom: `${from}T00:00:00+03:30`,
            periodTo: `${addDays(to, 1)}T00:00:00+03:30`,
            openingBalanceIrr: digits(opening),
            closingBalanceIrr: digits(closing),
            csv,
          })) !== null;
        if (ok) onDone();
        return ok;
      }}
    >
      <Field id="rec-up-account" label={t('admin.reconcile.upload.account')}>
        <select id="rec-up-account" value={iban} onChange={(e) => setIban(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.iban}>
              {a.bankNameFa} · {a.iban}
            </option>
          ))}
        </select>
      </Field>
      <div className="adm-cp__pair">
        <Field id="rec-up-from" label={t('admin.reconcile.upload.from')}>
          <select id="rec-up-from" value={from} onChange={(e) => setFrom(e.target.value)}>
            {dayOptions}
          </select>
        </Field>
        <Field id="rec-up-to" label={t('admin.reconcile.upload.to')}>
          <select id="rec-up-to" value={to} onChange={(e) => setTo(e.target.value)}>
            {dayOptions}
          </select>
        </Field>
      </div>
      <div className="adm-cp__pair">
        <Field id="rec-up-open" label={t('admin.reconcile.upload.opening')}>
          <input
            id="rec-up-open"
            dir="ltr"
            inputMode="numeric"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
          />
        </Field>
        <Field id="rec-up-close" label={t('admin.reconcile.upload.closing')}>
          <input
            id="rec-up-close"
            dir="ltr"
            inputMode="numeric"
            value={closing}
            onChange={(e) => setClosing(e.target.value)}
          />
        </Field>
      </div>
      <div className="adm-field">
        <label htmlFor="rec-up-file" className="adm-field__label">
          {t('admin.reconcile.upload.file')}
        </label>
        <input
          id="rec-up-file"
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => void e.target.files?.[0]?.text().then(setCsv)}
        />
      </div>
    </ActionDialog>
  );
}
