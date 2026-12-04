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
import { formatGramsFromMg, formatTehranJalali, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, SummaryRow, TextField, type StatusTone } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton } from './common.js';

/** Every reconciliation query sits under this prefix, so any action refreshes the whole screen. */
const KEY = ['staff-reconcile'] as const;
type Unit = 'IRR' | 'XAU750_MG' | 'EMAMI_PC';

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** A business date (`YYYY-MM-DD`, Asia/Tehran) as a Jalali day, e.g. ۲۳ آبان ۱۴۰۵. */
export const jalaliDay = (date: string): string => formatTehranJalali(new Date(`${date}T12:00:00+03:30`), 'd MMMM yyyy');
const hm = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
const stamp = (iso: string): string => formatTehranJalali(new Date(iso), 'yyyy/MM/dd HH:mm');

/** Today's business date in Tehran, and a date `n` days away (both `YYYY-MM-DD`). */
const tehranToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A signed figure in its unit: Toman from Rial, grams from mg, or whole coins. */
export function quantity(unit: Unit, value: string): string {
  const v = BigInt(value);
  const sign = v < 0n ? '−' : '';
  const abs = v < 0n ? -v : v;
  const body = unit === 'IRR' ? formatTomanFromRial(abs) : unit === 'XAU750_MG' ? formatGramsFromMg(abs) : toPersianDigits(abs.toString());
  return `${sign}${body} ${tDynamic(`admin.reconcile.unit.${unit}`)}`;
}

const OK_TONE: StatusTone = 'success';
const BAD_TONE: StatusTone = 'danger';

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ReconcilePage() {
  const days = useStaffQuery<{ days: BusinessDayView[] }>([...KEY, 'days'], '/v1/staff/reconciliation/days');
  const [picked, setPicked] = useState<string | null>(null);
  if (days.isPending) {
    return (
      <AdminPage title={t('admin.reconcile')}>
        <TableSkeleton />
      </AdminPage>
    );
  }
  if (days.isError) {
    return (
      <AdminPage title={t('admin.reconcile')}>
        <LoadError />
      </AdminPage>
    );
  }
  const list = days.data.days;
  if (list.length === 0) {
    return (
      <AdminPage title={t('admin.reconcile')}>
        <p className="sg-t-body admin__muted">{t('admin.reconcile.intro')}</p>
        <Alert tone="info" title={t('admin.reconcile.empty')} />
      </AdminPage>
    );
  }
  const date = picked !== null && list.some((d) => d.businessDate === picked) ? picked : list[0]!.businessDate;
  return <DayScreen key={date} date={date} days={list} onPick={setPicked} />;
}

function DayScreen({ date, days, onPick }: { date: string; days: BusinessDayView[]; onPick: (d: string) => void }) {
  const detail = useStaffQuery<BusinessDayDetail>([...KEY, 'day', date], `/v1/staff/reconciliation/days/${date}`);
  const positions = useStaffQuery<{ counterparties: CounterpartyPositionView[] }>([...KEY, 'counterparties', date], `/v1/staff/reconciliation/days/${date}/counterparties`);
  const yesterday = addDays(tehranToday(), -1);

  const picker = (
    <select className="admin__select reconcile__day" aria-label={t('admin.reconcile.day')} value={date} onChange={(e) => onPick(e.target.value)}>
      {days.map((d) => (
        <option key={d.businessDate} value={d.businessDate}>
          {jalaliDay(d.businessDate)}
          {d.businessDate === yesterday ? ` (${t('admin.reconcile.yesterday')})` : ''}
        </option>
      ))}
    </select>
  );

  if (detail.isPending) {
    return (
      <AdminPage title={t('admin.reconcile')} actions={picker}>
        <TableSkeleton />
      </AdminPage>
    );
  }
  if (detail.isError) {
    return (
      <AdminPage title={t('admin.reconcile')} actions={picker}>
        <LoadError />
      </AdminPage>
    );
  }
  const d = detail.data;
  const cards = sourceCards(d);
  const reconciled = cards.filter((c) => c.ok).length;
  return (
    <AdminPage title={t('admin.reconcile')} actions={<HeadActions date={date} detail={d} picker={picker} />}>
      <div className="admin__stack">
        <span className={`sg-t-caption reconcile__status reconcile__status--${reconciled === cards.length ? 'ok' : 'warn'}`}>
          {jalaliDay(date)} · {toPersianDigits(reconciled)} {t('admin.reconcile.reconciledOf')} · {tDynamic(`admin.reconcile.state.${d.day.state}`)}
        </span>
        <p className="sg-t-body admin__muted">{t('admin.reconcile.intro')}</p>
      </div>
      <div className="admin__grid reconcile__cards">
        <BankCard detail={d} ok={cards[0]!.ok} />
        <VaultCard detail={d} unit="XAU750_MG" ok={cards[1]!.ok} />
        <VaultCard detail={d} unit="EMAMI_PC" ok={cards[2]!.ok} />
        <CounterpartyCard date={date} ok={cards[3]!.ok} positions={positions.data?.counterparties} loading={positions.isPending} />
      </div>
      <OpenCases detail={d} />
      <PastDays days={days} />
      <StatementsPanel />
    </AdminPage>
  );
}

function HeadActions({ date, detail, picker }: { date: string; detail: BusinessDayDetail; picker: ReactNode }) {
  const action = useStaffAction(KEY);
  const [sent, setSent] = useState(false);
  const closable = detail.day.state === 'RECONCILED';
  return (
    <div className="admin__actions reconcile__head-actions">
      {picker}
      {detail.day.state !== 'CLOSED' ? (
        <Button size="sm" variant="secondary" loading={action.busy} isDisabled={action.busy} onPress={() => void action.run(`/v1/staff/reconciliation/days/${date}/run`)}>
          {t('admin.reconcile.run')}
        </Button>
      ) : null}
      <ConfirmAction
        label={t('admin.reconcile.closeDay')}
        title={`${t('admin.reconcile.closeDay')} · ${jalaliDay(date)}`}
        description={t('admin.reconcile.closeDayHint')}
        isDisabled={!closable}
        busy={action.busy}
        extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
        onConfirm={async () => {
          const ok = (await action.run(`/v1/staff/reconciliation/days/${date}/close`)) !== null;
          setSent(ok);
          return ok;
        }}
      />
      {!closable && detail.day.state === 'OPEN' ? <span className="sg-t-caption admin__muted">{t('admin.reconcile.closeDayBlocked')}</span> : null}
      {sent ? <span className="sg-t-caption">{t('admin.reconcile.sentForApproval')}</span> : null}
      {!sent && action.error ? <Alert tone="danger" title={action.error} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Source cards
// ---------------------------------------------------------------------------

const liveOf = (d: BusinessDayDetail): ReconciliationCaseView[] => d.cases.filter((c) => c.state !== 'RESOLVED');
const liveIn = (d: BusinessDayDetail, source: ReconciliationSource): number => liveOf(d).filter((c) => reconciliationSourceOf(c.kind) === source).length;

/** The design's four cards: bank, gold count, coin count, counterparties. */
function sourceCards(d: BusinessDayDetail): Array<{ ok: boolean }> {
  const countMissing = liveOf(d).some((c) => c.kind === 'VAULT_COUNT_MISSING');
  const vaultOk = (unit: Unit): boolean => {
    const c = d.vault.count;
    if (!c) return !countMissing;
    return unit === 'XAU750_MG' ? c.goldMgCounted === c.goldMgLedger : c.coinsCounted === c.coinsLedger;
  };
  return [
    { ok: d.snapshot !== null && liveIn(d, 'bank') === 0 },
    { ok: vaultOk('XAU750_MG') },
    { ok: vaultOk('EMAMI_PC') },
    { ok: liveIn(d, 'counterparties') === 0 },
  ];
}

function SourceCard({ title, ok, status, children }: { title: string; ok: boolean; status?: string; children: ReactNode }) {
  return (
    <section className="admin__panel reconcile__card">
      <div className="reconcile__card-head">
        <h2 className="sg-t-body-strong">{title}</h2>
        <Badge tone={ok ? OK_TONE : BAD_TONE}>{status ?? (ok ? t('admin.reconcile.matched') : t('admin.reconcile.mismatch'))}</Badge>
      </div>
      <div>{children}</div>
    </section>
  );
}

function Difference({ unit, value }: { unit: Unit; value: bigint }) {
  return <span className={value === 0n ? 'reconcile__ok' : 'reconcile__bad'}>{quantity(unit, value.toString())}</span>;
}

function BankCard({ detail, ok }: { detail: BusinessDayDetail; ok: boolean }) {
  const s = detail.snapshot;
  return (
    <SourceCard title={t('admin.reconcile.card.bank')} ok={ok}>
      {s ? (
        <>
          <SummaryRow label={t('admin.reconcile.liabilities')} value={formatTomanFromRial(s.customerLiabilitiesIrr)} />
          <SummaryRow label={t('admin.reconcile.customerFundsBank')} value={formatTomanFromRial(s.customerFundsBankIrr)} divider />
          <SummaryRow label={t('admin.reconcile.difference')} value={<Difference unit="IRR" value={BigInt(s.segregationGapIrr)} />} divider />
        </>
      ) : (
        <span className="sg-t-body admin__muted">{t('admin.reconcile.noSnapshot')}</span>
      )}
    </SourceCard>
  );
}

function VaultCard({ detail, unit, ok }: { detail: BusinessDayDetail; unit: 'XAU750_MG' | 'EMAMI_PC'; ok: boolean }) {
  const c = detail.vault.count;
  const gold = unit === 'XAU750_MG';
  const title = gold ? t('admin.reconcile.card.gold') : t('admin.reconcile.card.coins');
  const missing = liveOf(detail).some((x) => x.kind === 'VAULT_COUNT_MISSING');
  if (!c) {
    const ledger = gold ? detail.vault.goldLedgerMg : detail.vault.coinsLedger;
    return (
      <SourceCard title={title} ok={ok} status={missing ? t('admin.reconcile.noCount') : t('admin.reconcile.notDue')}>
        {ledger !== null ? <SummaryRow label={t('admin.reconcile.perLedger')} value={quantity(unit, ledger)} /> : null}
      </SourceCard>
    );
  }
  const ledger = gold ? c.goldMgLedger : c.coinsLedger;
  const counted = gold ? c.goldMgCounted : c.coinsCounted;
  return (
    <SourceCard title={title} ok={ok}>
      <SummaryRow label={t('admin.reconcile.perLedger')} value={quantity(unit, ledger)} />
      <SummaryRow label={`${t('admin.reconcile.counted')} ${hm(c.completedAt)}`} value={quantity(unit, counted)} divider />
      <SummaryRow label={t('admin.reconcile.difference')} value={<Difference unit={unit} value={BigInt(counted) - BigInt(ledger)} />} divider />
    </SourceCard>
  );
}

function CounterpartyCard({ date, ok, positions, loading }: { date: string; ok: boolean; positions: CounterpartyPositionView[] | undefined; loading: boolean }) {
  return (
    <SourceCard title={t('admin.reconcile.card.counterparties')} ok={ok}>
      {loading ? <TableSkeleton /> : null}
      {positions && positions.length === 0 ? <span className="sg-t-body admin__muted">{t('admin.reconcile.noCounterparties')}</span> : null}
      {positions?.map((p, i) => {
        const derived = BigInt(p.derivedNet);
        const side = derived >= 0n ? t('admin.reconcile.owedToUs') : t('admin.reconcile.weOwe');
        return (
          <div key={`${p.counterpartyId}:${p.unit}`} className="admin__stack">
            <SummaryRow label={`${p.counterpartyName} · ${t('admin.reconcile.perLedger')}`} value={`${quantity(p.unit, p.derivedNet)} ${side}`} divider={i > 0} />
            <SummaryRow label={t('admin.reconcile.counterpartyStatement')} value={p.statedNet === null ? t('admin.reconcile.notStated') : quantity(p.unit, p.statedNet)} />
            {p.differenceNet !== null ? <SummaryRow label={t('admin.reconcile.difference')} value={<Difference unit={p.unit} value={BigInt(p.differenceNet)} />} /> : null}
          </div>
        );
      })}
      {positions && positions.length > 0 ? <CounterpartyStatementForm date={date} positions={positions} /> : null}
    </SourceCard>
  );
}

function CounterpartyStatementForm({ date, positions }: { date: string; positions: CounterpartyPositionView[] }) {
  const action = useStaffAction(KEY);
  const [choice, setChoice] = useState(0);
  const [stated, setStated] = useState('');
  const p = positions[Math.min(choice, positions.length - 1)]!;
  const typed = normaliseDigits(stated).replace(/[^0-9-]/g, '');
  // Rial balances are typed in Toman, as the screen shows them; metal in mg, coins as a count
  const value = /^-?\d+$/.test(typed) && p.unit === 'IRR' ? (BigInt(typed) * 10n).toString() : typed;
  return (
    <ConfirmAction
      label={t('admin.reconcile.enterStatement')}
      title={t('admin.reconcile.enterStatement')}
      description={`${p.counterpartyName} · ${jalaliDay(date)}`}
      variant="secondary"
      busy={action.busy}
      extra={
        <div className="admin__stack">
          <select className="admin__select" aria-label={t('admin.reconcile.counterparty')} value={choice} onChange={(e) => setChoice(Number(e.target.value))}>
            {positions.map((x, i) => (
              <option key={`${x.counterpartyId}:${x.unit}`} value={i}>
                {x.counterpartyName} · {tDynamic(`admin.reconcile.unit.${x.unit}`)}
              </option>
            ))}
          </select>
          <TextField
            label={t('admin.reconcile.statedNet')}
            value={stated}
            onChange={setStated}
            inputDir="ltr"
            endAdornment={tDynamic(`admin.reconcile.inputUnit.${p.unit}`)}
          />
          {action.error ? <Alert tone="danger" title={action.error} /> : null}
        </div>
      }
      onConfirm={async () =>
        /^-?\d+$/.test(value) &&
        (await action.run('/v1/staff/counterparty-statements', { counterpartyId: p.counterpartyId, businessDate: date, unit: p.unit, statedNet: value })) !== null
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Open cases
// ---------------------------------------------------------------------------

function caseTitle(c: ReconciliationCaseView): string {
  const s = c.subject;
  const base = tDynamic(`admin.reconcile.kind.${c.kind}`);
  if (c.kind === 'BANK_UNMATCHED_JOURNAL' && s.journalType) return `${tDynamic(`admin.reconcile.journal.${s.journalType}`)} ${base}`;
  if (c.kind === 'BANK_UNMATCHED_LINE' && s.trackingNumber) return `${base} · ${toPersianDigits(s.trackingNumber)}`;
  if (s.counterpartyName) return `${base} · ${s.counterpartyName}`;
  if (s.iban) return `${base} · ${s.iban}`;
  return base;
}

function caseNote(c: ReconciliationCaseView): string | null {
  if (c.state === 'CARRIED_FORWARD' && c.carriedUntil) {
    const until = `${t('admin.reconcile.carriedUntil')} ${jalaliDay(c.carriedUntil)}`;
    return [until, c.overdue ? t('admin.reconcile.overdue') : null, c.note].filter(Boolean).join(' · ');
  }
  return c.note;
}

function OpenCases({ detail }: { detail: BusinessDayDetail }) {
  const live = liveOf(detail);
  const b = detail.blocking;
  const others = [
    ['overdueCarried', b.overdueCarried],
    ['ledgerFindings', b.ledgerFindings],
    ['inventoryItems', b.inventoryItems],
  ] as const;
  return (
    <section className="admin__stack">
      <h2 className="sg-t-title">{t('admin.reconcile.openCases')}</h2>
      {live.length === 0 ? (
        <span className="sg-t-body admin__muted">{t('admin.reconcile.noOpenCases')}</span>
      ) : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.reconcile.col.item')}</th>
                <th>{t('admin.reconcile.col.source')}</th>
                <th>{t('admin.reconcile.col.amount')}</th>
                <th>{t('admin.reconcile.col.action')}</th>
              </tr>
            </thead>
            <tbody>
              {live.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="admin__stack reconcile__case">
                      <span className="sg-t-body-strong">{caseTitle(c)}</span>
                      {caseNote(c) ? <span className="sg-t-caption admin__muted">{caseNote(c)}</span> : null}
                    </div>
                  </td>
                  <td>{tDynamic(`admin.reconcile.source.${reconciliationSourceOf(c.kind)}`)}</td>
                  <td className="reconcile__num">{c.amount === '0' ? '—' : quantity(c.unit, c.amount)}</td>
                  <td>
                    <CaseActions c={c} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {others.some(([, n]) => n > 0) ? (
        <Alert tone="warning" title={t('admin.reconcile.otherBlockers')}>
          {others
            .filter(([, n]) => n > 0)
            .map(([k, n]) => `${toPersianDigits(n)} ${tDynamic(`admin.reconcile.blocker.${k}`)}`)
            .join(' · ')}
        </Alert>
      ) : null}
    </section>
  );
}

function CaseActions({ c }: { c: ReconciliationCaseView }) {
  const unattributed = c.refKey.startsWith('unattributed:');
  const actions: ReactNode[] = [];
  if (c.kind === 'BANK_UNMATCHED_LINE' || c.kind === 'BANK_BALANCE_DIFF') actions.push(<CorrectAction key="correct" c={c} />);
  if (c.kind === 'BANK_UNMATCHED_LINE') actions.push(<MatchAction key="match" c={c} />);
  if (c.kind === 'SEGREGATION_SHORTFALL' || c.kind === 'SEGREGATION_EXCESS') actions.push(<TransferAction key="transfer" c={c} />);
  if ((c.kind === 'BANK_UNMATCHED_LINE' || c.kind === 'BANK_UNMATCHED_JOURNAL' || c.kind === 'COUNTERPARTY_DIFF') && !unattributed) {
    actions.push(<CarryAction key="carry" c={c} />);
  }
  const hint = unattributed ? 'admin.reconcile.hint.unattributed' : `admin.reconcile.hint.${c.kind}`;
  return (
    <div className="admin__actions">
      {actions}
      {tDynamic(hint) !== hint ? <span className="sg-t-caption admin__muted">{tDynamic(hint)}</span> : null}
    </div>
  );
}

function Sent({ sent }: { sent: boolean }) {
  return sent ? <span className="sg-t-caption">{t('admin.reconcile.sentForApproval')}</span> : null;
}

function CorrectAction({ c }: { c: ReconciliationCaseView }) {
  const action = useStaffAction(KEY);
  const moneyIn = BigInt(c.amount) > 0n;
  const [counter, setCounter] = useState<'suspense' | 'expenses'>(moneyIn ? 'suspense' : 'expenses');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <>
      <ConfirmAction
        label={t('admin.reconcile.action.correct')}
        title={`${t('admin.reconcile.action.correct')} · ${quantity(c.unit, c.amount)}`}
        description={t('admin.reconcile.correctHint')}
        variant="tonal"
        busy={action.busy}
        extra={
          <div className="admin__stack">
            <select className="admin__select" aria-label={t('admin.reconcile.counter')} value={counter} onChange={(e) => setCounter(e.target.value as 'suspense' | 'expenses')}>
              <option value="suspense">{t('admin.reconcile.counter.suspense')}</option>
              {moneyIn ? null : <option value="expenses">{t('admin.reconcile.counter.expenses')}</option>}
            </select>
            <TextField label={t('admin.reconcile.note')} value={note} onChange={setNote} />
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </div>
        }
        onConfirm={async () => {
          const ok = note.trim() !== '' && (await action.run(`/v1/staff/reconciliation/cases/${c.id}/correct`, { counterAccount: counter, note: note.trim() })) !== null;
          setSent(ok);
          return ok;
        }}
      />
      <Sent sent={sent} />
    </>
  );
}

function MatchAction({ c }: { c: ReconciliationCaseView }) {
  const action = useStaffAction(KEY);
  const [pick, setPick] = useState<MatchCandidateView | null>(null);
  return (
    <ConfirmAction
      label={t('admin.reconcile.action.match')}
      title={`${t('admin.reconcile.action.match')} · ${caseTitle(c)}`}
      description={quantity(c.unit, c.amount)}
      variant="secondary"
      busy={action.busy}
      extra={
        // rendered only while the dialog is open, so the picker loads on demand
        <div className="admin__stack">
          <MatchCandidates caseId={c.id} pick={pick} onPick={setPick} />
          {action.error ? <Alert tone="danger" title={action.error} /> : null}
        </div>
      }
      onConfirm={async () =>
        pick !== null && (await action.run(`/v1/staff/reconciliation/cases/${c.id}/match`, { lineId: c.refKey, movement: { kind: pick.kind, id: pick.id } })) !== null
      }
    />
  );
}

function MatchCandidates({ caseId, pick, onPick }: { caseId: string; pick: MatchCandidateView | null; onPick: (m: MatchCandidateView) => void }) {
  const q = useStaffQuery<{ candidates: MatchCandidateView[] }>([...KEY, 'candidates', caseId], `/v1/staff/reconciliation/cases/${caseId}/match-candidates`);
  if (q.isPending) return <TableSkeleton />;
  if (q.isError) return <LoadError />;
  if (q.data.candidates.length === 0) return <span className="sg-t-body admin__muted">{t('admin.reconcile.noCandidates')}</span>;
  return (
    <fieldset className="admin__fieldset admin__stack">
      {q.data.candidates.map((m) => (
        <label key={`${m.kind}:${m.id}`} className="reconcile__choice">
          <input type="radio" name={`match-${caseId}`} checked={pick?.id === m.id} onChange={() => onPick(m)} />
          <span className="sg-t-body">
            {tDynamic(`admin.reconcile.movement.${m.kind}`)} · {quantity('IRR', m.amountIrr)} · {stamp(m.postedAt)}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function CarryAction({ c }: { c: ReconciliationCaseView }) {
  const action = useStaffAction(KEY);
  const options = [1, 2, 3].map((n) => addDays(c.businessDate, n));
  const [until, setUntil] = useState(options[0]!);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <>
      <ConfirmAction
        label={t('admin.reconcile.action.carry')}
        title={`${t('admin.reconcile.action.carry')} · ${caseTitle(c)}`}
        description={t('admin.reconcile.closeDayHint')}
        variant="secondary"
        busy={action.busy}
        extra={
          <div className="admin__stack">
            <select className="admin__select" aria-label={t('admin.reconcile.expectedBy')} value={until} onChange={(e) => setUntil(e.target.value)}>
              {options.map((d) => (
                <option key={d} value={d}>
                  {t('admin.reconcile.expectedBy')} {jalaliDay(d)}
                </option>
              ))}
            </select>
            <TextField label={t('admin.reconcile.note')} value={note} onChange={setNote} />
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </div>
        }
        onConfirm={async () => {
          const ok = note.trim() !== '' && (await action.run(`/v1/staff/reconciliation/cases/${c.id}/carry-forward`, { expectedBy: until, note: note.trim() })) !== null;
          setSent(ok);
          return ok;
        }}
      />
      <Sent sent={sent} />
    </>
  );
}

function TransferAction({ c }: { c: ReconciliationCaseView }) {
  const action = useStaffAction(KEY);
  const transfers = useStaffQuery<{ transfers: TreasuryTransferView[] }>([...KEY, 'transfers'], '/v1/staff/treasury/transfers?state=EXECUTED');
  const direction = c.kind === 'SEGREGATION_SHORTFALL' ? 'TOP_UP_CUSTOMER_FUNDS' : 'SWEEP_TO_OPERATING';
  const fitting = (transfers.data?.transfers ?? []).filter((x) => x.direction === direction && x.executedAt !== null);
  const [pick, setPick] = useState<string>('');
  return (
    <ConfirmAction
      label={t('admin.reconcile.action.transfer')}
      title={`${t('admin.reconcile.action.transfer')} · ${quantity('IRR', c.amount)}`}
      description={tDynamic(`admin.reconcile.kind.${c.kind}`)}
      variant="tonal"
      busy={action.busy}
      extra={
        <div className="admin__stack">
          {fitting.length === 0 ? (
            <span className="sg-t-body admin__muted">{t('admin.reconcile.noTransfers')}</span>
          ) : (
            <select className="admin__select" aria-label={t('admin.reconcile.transferPick')} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{t('admin.reconcile.transferPick')}</option>
              {fitting.map((x) => (
                <option key={x.id} value={x.id}>
                  {quantity('IRR', x.amountIrr)} · {stamp(x.executedAt!)} · {toPersianDigits(x.trackingNumber ?? '')}
                </option>
              ))}
            </select>
          )}
          {action.error ? <Alert tone="danger" title={action.error} /> : null}
        </div>
      }
      onConfirm={async () => pick !== '' && (await action.run(`/v1/staff/reconciliation/cases/${c.id}/transfer`, { transferId: pick })) !== null}
    />
  );
}

// ---------------------------------------------------------------------------
// Past days and statements
// ---------------------------------------------------------------------------

function sourceCell(d: BusinessDayView, source: ReconciliationSource): string {
  const n = d.openBySource[source];
  return n === 0 ? t('admin.reconcile.cellOk') : `${toPersianDigits(n)} ${t('admin.reconcile.mismatch')}`;
}

function PastDays({ days }: { days: BusinessDayView[] }) {
  return (
    <section className="admin__stack">
      <h2 className="sg-t-title">{t('admin.reconcile.pastDays')}</h2>
      <div className="admin__table-wrap">
        <table className="admin__table">
          <thead>
            <tr>
              <th>{t('admin.reconcile.col.day')}</th>
              <th>{t('admin.reconcile.source.bank')}</th>
              <th>{t('admin.reconcile.source.vault')}</th>
              <th>{t('admin.reconcile.source.counterparties')}</th>
              <th>{t('admin.reconcile.col.checker')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.businessDate}>
                <td>{jalaliDay(d.businessDate)}</td>
                <td>{sourceCell(d, 'bank')}</td>
                <td>{sourceCell(d, 'vault')}</td>
                <td>{sourceCell(d, 'counterparties')}</td>
                <td>{d.state === 'CLOSED' ? (d.closedByName ?? '—') : tDynamic(`admin.reconcile.state.${d.state}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StatementsPanel() {
  const seg = useStaffQuery<{ segregation: SegregationView }>([...KEY, 'segregation'], '/v1/staff/treasury/segregation');
  const list = useStaffQuery<{ statements: BankStatementView[] }>([...KEY, 'statements'], '/v1/staff/bank-statements');
  if (seg.isPending || list.isPending) return <TableSkeleton />;
  if (seg.isError || list.isError) return <LoadError />;
  const accounts = [...seg.data.segregation.accounts.customerFunds, ...seg.data.segregation.accounts.operating];
  return (
    <section className="admin__panel">
      <div className="reconcile__card-head">
        <h2 className="sg-t-title">{t('admin.reconcile.statements')}</h2>
        <UploadStatement accounts={accounts} />
      </div>
      {accounts.map((a) => {
        const latest = list.data.statements.filter((s) => s.companyIban === a.iban).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
        return (
          <div key={a.id} className="admin__stack">
            <span className="sg-t-body-strong">
              {a.bankNameFa} · <span className="sg-ltr">{a.iban}</span>
            </span>
            {latest ? (
              <>
                <SummaryRow label={t('admin.reconcile.lastUpload')} value={`${stamp(latest.createdAt)} · ${toPersianDigits(latest.lineCount)} ${t('admin.reconcile.rowsUnit')}`} />
                <SummaryRow label={t('admin.reconcile.matchedRows')} value={toPersianDigits(latest.matchedCount)} />
                <SummaryRow label={t('admin.reconcile.unmatchedRows')} value={toPersianDigits(latest.lineCount - latest.matchedCount)} />
              </>
            ) : (
              <span className="sg-t-caption admin__muted">{t('admin.reconcile.noStatement')}</span>
            )}
          </div>
        );
      })}
    </section>
  );
}

function UploadStatement({ accounts }: { accounts: Array<{ id: string; bankNameFa: string; iban: string }> }) {
  const action = useStaffAction(KEY);
  const today = tehranToday();
  const dates = Array.from({ length: 14 }, (_, i) => addDays(today, -i));
  const [iban, setIban] = useState(accounts[0]?.iban ?? '');
  const [from, setFrom] = useState(dates[1]!);
  const [to, setTo] = useState(dates[1]!);
  const [opening, setOpening] = useState('');
  const [closing, setClosing] = useState('');
  const [csv, setCsv] = useState<string | null>(null);
  const digits = (v: string): string => normaliseDigits(v).replace(/[^0-9-]/g, '');
  const dayOptions = dates.map((d) => (
    <option key={d} value={d}>
      {jalaliDay(d)}
    </option>
  ));
  return (
    <ConfirmAction
      label={t('admin.reconcile.upload')}
      title={t('admin.reconcile.upload')}
      description={iban}
      variant="secondary"
      busy={action.busy}
      extra={
        <div className="admin__stack">
          <select className="admin__select" aria-label={t('admin.reconcile.upload.account')} value={iban} onChange={(e) => setIban(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.iban}>
                {a.bankNameFa} · {a.iban}
              </option>
            ))}
          </select>
          <select className="admin__select" aria-label={t('admin.reconcile.upload.from')} value={from} onChange={(e) => setFrom(e.target.value)}>
            {dayOptions}
          </select>
          <select className="admin__select" aria-label={t('admin.reconcile.upload.to')} value={to} onChange={(e) => setTo(e.target.value)}>
            {dayOptions}
          </select>
          <TextField label={t('admin.reconcile.upload.opening')} value={opening} onChange={setOpening} inputDir="ltr" />
          <TextField label={t('admin.reconcile.upload.closing')} value={closing} onChange={setClosing} inputDir="ltr" />
          <label className="admin__stack">
            <span className="sg-t-label">{t('admin.reconcile.upload.file')}</span>
            <input type="file" accept=".csv,text/csv" onChange={(e) => void e.target.files?.[0]?.text().then(setCsv)} />
          </label>
          {action.error ? <Alert tone="danger" title={action.error} /> : null}
        </div>
      }
      onConfirm={async () =>
        csv !== null &&
        from <= to &&
        /^-?\d+$/.test(digits(opening)) &&
        /^-?\d+$/.test(digits(closing)) &&
        (await action.run('/v1/staff/bank-statements', {
          companyIban: iban,
          // a statement covers whole business days: Tehran midnight to Tehran midnight (UTC+03:30, no DST)
          periodFrom: `${from}T00:00:00+03:30`,
          periodTo: `${addDays(to, 1)}T00:00:00+03:30`,
          openingBalanceIrr: digits(opening),
          closingBalanceIrr: digits(closing),
          csv,
        })) !== null
      }
    />
  );
}
