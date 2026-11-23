import {
  PIECE_FILTERS,
  SAFE_PURPOSES,
  type InventoryPieceList,
  type InventoryPieceView,
  type PieceFilter,
  type SafeSessionView,
  type TreasuryView,
  type VaultCountView,
} from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatTehranJalali, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Checkbox, SegmentedControl, TextField, type StatusTone } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton } from './common.js';

const TREASURY_KEY = ['staff-treasury'] as const;
const grams = (mg: string | bigint): string => `${formatGramsFromMg(BigInt(mg))} ${t('admin.treasury.grams')}`;
const digitsOnly = (v: string): string => normaliseDigits(v).replace(/[^0-9]/g, '');
const hm = (iso: string): string => formatTehranJalali(new Date(iso), 'yyyy/MM/dd HH:mm');

const STATUS_TONE: Record<InventoryPieceView['status'], StatusTone> = {
  FREE: 'success',
  RESERVED_DELIVERY: 'warning',
  IN_TRANSIT: 'neutral',
  DELIVERED: 'neutral',
  CONVERTED: 'neutral',
};

function Kpis({ v }: { v: TreasuryView }) {
  const g = v.gold;
  const c = v.coins;
  const healthy = g.coveragePpm === null || BigInt(g.coveragePpm) >= 1_000_000n;
  const coinOwned = BigInt(c.vault) - BigInt(c.customerLiabilities);
  return (
    <div className="admin__grid">
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.treasury.coverage')}</span>
        <span className="sg-t-title">{g.coveragePpm ? formatPpmPercent(g.coveragePpm) : '—'}</span>
        <Badge tone={healthy ? 'success' : 'danger'}>{healthy ? t('admin.treasury.coverageHealthy') : t('admin.treasury.coverageBreach')}</Badge>
      </div>
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.treasury.vaultGold')}</span>
        <span className="sg-t-title">{grams(g.vault)}</span>
        <span className="sg-t-caption">
          {t('admin.treasury.eq750')} · {toPersianDigits(g.backingPieces)} {t('admin.treasury.pieceUnit')}
        </span>
        <span className="sg-t-caption admin__muted">
          {g.source === 'LEDGER' ? t('admin.treasury.sourceLedger') : `${t('admin.treasury.ledgerVault')}: ${grams(g.ledgerVault)}`}
        </span>
      </div>
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.treasury.liabilities')}</span>
        <span className="sg-t-title">{grams(g.customerLiabilities)}</span>
      </div>
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.treasury.sellCapacity')}</span>
        <span className="sg-t-title">{grams(g.capacity)}</span>
        <span className="sg-t-caption">{t('admin.treasury.sellCapacityHint')}</span>
      </div>
      <div className="admin__panel">
        <span className="sg-t-caption admin__muted">{t('admin.treasury.coin')}</span>
        <span className="sg-t-title">
          {toPersianDigits(c.vault)} {t('admin.treasury.coinsUnit')}
        </span>
        <span className="sg-t-caption">
          {t('admin.treasury.coinLiability')} {toPersianDigits(c.customerLiabilities)} · {t('admin.treasury.companyOwned')} {toPersianDigits(coinOwned.toString())}
        </span>
      </div>
    </div>
  );
}

function CountDiffAlert({ v }: { v: TreasuryView }) {
  const action = useStaffAction(TREASURY_KEY);
  const [note, setNote] = useState('');
  if (!v.countDiffOpen) return null;
  return (
    <Alert tone="danger" title={t('admin.treasury.countDiffOpen')}>
      {v.openItems.map((i) => (
        <div key={i.id} className="admin__stack">
          <span className="sg-t-body">
            {t('admin.treasury.diffWithLedger')}: {i.unit === 'XAU750_MG' ? grams(i.amount) : `${toPersianDigits(i.amount)} ${t('admin.treasury.coin')}`}
          </span>
          <ConfirmAction
            label={t('admin.treasury.waive')}
            title={t('admin.treasury.waive')}
            description={i.unit === 'XAU750_MG' ? grams(i.amount) : `${toPersianDigits(i.amount)} ${t('admin.treasury.coin')}`}
            variant="danger-soft"
            isDisabled={false}
            busy={action.busy}
            extra={
              <>
                <TextField label={t('admin.treasury.waiveNote')} value={note} onChange={setNote} />
                {action.error ? <Alert tone="danger" title={action.error} /> : null}
              </>
            }
            onConfirm={async () => note.trim() !== '' && (await action.run(`/v1/staff/vault-counts/reconciliation/${i.id}/waive`, { note: note.trim() })) !== null}
          />
        </div>
      ))}
    </Alert>
  );
}

function sessionLine(s: SafeSessionView): string {
  const people = [s.openerName, s.confirmerName].filter((p): p is string => !!p).join(' + ');
  return `${tDynamic(`admin.treasury.purpose.${s.purpose}`)} · ${hm(s.openedAt ?? s.requestedAt)} · ${people}`;
}

function SafePanel({ v }: { v: TreasuryView }) {
  const action = useStaffAction(TREASURY_KEY);
  const [purpose, setPurpose] = useState<(typeof SAFE_PURPOSES)[number]>('INTAKE');
  const [note, setNote] = useState('');
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.treasury.safeAccess')}</h2>
      {v.safe.active.map((s) => (
        <div key={s.id} className="admin__stack">
          <span className="sg-t-body-strong">
            {sessionLine(s)} · <Badge tone={s.state === 'OPEN' ? 'warning' : 'neutral'}>{tDynamic(`admin.treasury.safeState.${s.state}`)}</Badge>
          </span>
          {s.state === 'AWAITING_CONFIRM' ? (
            <ConfirmAction
              label={t('admin.treasury.safeConfirm')}
              title={t('admin.treasury.safeConfirm')}
              description={sessionLine(s)}
              busy={action.busy}
              extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
              onConfirm={async () => (await action.run(`/v1/staff/safe/${s.id}/confirm`)) !== null}
            />
          ) : null}
          <ConfirmAction
            label={t('admin.treasury.safeClose')}
            title={t('admin.treasury.safeClose')}
            description={sessionLine(s)}
            variant="secondary"
            busy={action.busy}
            extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
            onConfirm={async () => (await action.run(`/v1/staff/safe/${s.id}/close`)) !== null}
          />
        </div>
      ))}
      <ul className="admin__stack">
        {v.safe.recent
          .filter((s) => s.state === 'CLOSED')
          .map((s) => (
            <li key={s.id} className="sg-t-caption">
              {sessionLine(s)}
            </li>
          ))}
      </ul>
      <details>
        <summary className="sg-t-body-strong">{t('admin.treasury.safeRequest')}</summary>
        <div className="admin__stack">
          <select className="admin__select" aria-label={t('admin.treasury.safePurpose')} value={purpose} onChange={(e) => setPurpose(e.target.value as typeof purpose)}>
            {SAFE_PURPOSES.map((p) => (
              <option key={p} value={p}>
                {tDynamic(`admin.treasury.purpose.${p}`)}
              </option>
            ))}
          </select>
          <TextField label={t('admin.orderDetail.internalNote')} value={note} onChange={setNote} />
          <ConfirmAction
            label={t('admin.treasury.safeRequest')}
            title={t('admin.treasury.safeRequest')}
            description={tDynamic(`admin.treasury.purpose.${purpose}`)}
            busy={action.busy}
            extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
            onConfirm={async () => (await action.run('/v1/staff/safe/open', { purpose, ...(note.trim() ? { note: note.trim() } : {}) })) !== null}
          />
        </div>
      </details>
      <p className="sg-t-caption admin__muted">{t('admin.treasury.safeNote')}</p>
    </div>
  );
}

function SessionSelect({ sessions, value, onChange }: { sessions: SafeSessionView[]; value: string; onChange: (id: string) => void }) {
  if (sessions.length === 0) return <Alert tone="warning" title={t('admin.treasury.noOpenSession')} />;
  return (
    <select className="admin__select" aria-label={t('admin.treasury.form.session')} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('admin.treasury.form.session')}</option>
      {sessions.map((s) => (
        <option key={s.id} value={s.id}>
          {sessionLine(s)}
        </option>
      ))}
    </select>
  );
}

function IntakePanel({ v }: { v: TreasuryView }) {
  const action = useStaffAction(TREASURY_KEY);
  const [kind, setKind] = useState<InventoryPieceView['kind']>('MELTED');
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
  const body: Record<string, string> = { kind, status: transit ? 'IN_TRANSIT' : 'FREE', location: location.trim() };
  if (coin) Object.assign(body, { coinCount: coins, sealNumber: seal.trim() });
  else Object.assign(body, { scaleWeightMg: weight }, purity ? { purityPpt: purity } : {}, assay.trim() ? { assayCode: assay.trim() } : {}, lab.trim() ? { lab: lab.trim() } : {});
  if (!transit) body['safeSessionId'] = session;
  const valid =
    location.trim() !== '' &&
    (coin ? coins !== '' && seal.trim() !== '' && session !== '' : weight !== '' && (transit || (purity !== '' && assay.trim() !== '' && session !== '')));
  return (
    <details className="admin__panel">
      <summary className="sg-t-title">{t('admin.treasury.intake')}</summary>
      <div className="admin__stack">
        <select className="admin__select" aria-label={t('admin.treasury.form.kind')} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {(['MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'HEDGE_IN_TRANSIT'] as const).map((k) => (
            <option key={k} value={k}>
              {tDynamic(`admin.treasury.kind.${k}`)}
            </option>
          ))}
        </select>
        {coin ? (
          <>
            <TextField label={t('admin.treasury.form.coinCount')} value={coins} onChange={(x) => setCoins(digitsOnly(x))} inputDir="ltr" />
            <TextField label={t('admin.treasury.seal')} value={seal} onChange={setSeal} inputDir="ltr" />
          </>
        ) : (
          <>
            {kind !== 'HEDGE_IN_TRANSIT' ? (
              <Checkbox isSelected={inTransit} onChange={setInTransit}>
                {t('admin.treasury.form.inTransit')}
              </Checkbox>
            ) : null}
            <TextField label={t('admin.treasury.form.weightMg')} value={weight} onChange={(x) => setWeight(digitsOnly(x))} inputDir="ltr" />
            {transit ? null : (
              <>
                <TextField label={t('admin.treasury.form.purity')} value={purity} onChange={(x) => setPurity(digitsOnly(x))} inputDir="ltr" />
                <TextField label={t('admin.treasury.assay')} value={assay} onChange={setAssay} inputDir="ltr" />
                <TextField label={t('admin.treasury.lab')} value={lab} onChange={setLab} />
              </>
            )}
          </>
        )}
        <TextField label={t('admin.treasury.form.location')} value={location} onChange={setLocation} />
        {transit ? null : <SessionSelect sessions={sessions} value={session} onChange={setSession} />}
        <p className="sg-t-caption admin__muted">{t('admin.treasury.form.serverComputes')}</p>
        <ConfirmAction
          label={t('admin.treasury.intake')}
          title={t('admin.treasury.intake')}
          description={`${tDynamic(`admin.treasury.kind.${kind}`)} · ${coin ? `${toPersianDigits(coins || '0')} ${t('admin.treasury.coinsUnit')}` : grams(weight || '0')}${purity && !coin ? ` · ${t('admin.treasury.col.purity')} ${toPersianDigits(purity)}` : ''}`}
          isDisabled={!valid}
          busy={action.busy}
          extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
          onConfirm={async () => (await action.run('/v1/staff/inventory/pieces', body)) !== null}
        />
      </div>
    </details>
  );
}

function countLine(c: VaultCountView): string {
  return [c.starterName, c.confirmerName].filter((p): p is string => !!p).join(' و ');
}

function CountPanel({ v }: { v: TreasuryView }) {
  const action = useStaffAction(TREASURY_KEY);
  const [session, setSession] = useState('');
  const [goldMg, setGoldMg] = useState('');
  const [coins, setCoins] = useState('');
  const last = v.lastCount;
  const active = v.activeCount;
  const sessions = v.safe.active.filter((s) => s.state === 'OPEN' && s.purpose === 'COUNT');
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.treasury.dailyCount')}</h2>
      {last ? (
        <dl className="admin__stack">
          <dt className="sg-t-caption admin__muted">{t('admin.treasury.lastCount')}</dt>
          <dd className="sg-t-body">{last.completedAt ? hm(last.completedAt) : '—'}</dd>
          <dt className="sg-t-caption admin__muted">{t('admin.treasury.counters')}</dt>
          <dd className="sg-t-body">{countLine(last)}</dd>
          <dt className="sg-t-caption admin__muted">{t('admin.treasury.diffWithLedger')}</dt>
          <dd className="sg-t-body">
            {grams(last.goldDiffMg ?? '0')} · {toPersianDigits(last.coinDiff ?? '0')} {t('admin.treasury.coin')}
          </dd>
        </dl>
      ) : (
        <p className="sg-t-body admin__muted">{t('admin.treasury.count.none')}</p>
      )}
      {active ? (
        <div className="admin__stack">
          <span className="sg-t-body-strong">
            {t('admin.treasury.todayCount')} · <Badge tone="warning">{t('admin.treasury.count.awaiting')}</Badge>
          </span>
          <span className="sg-t-body">
            {grams(active.goldMgCounted ?? '0')} · {toPersianDigits(active.coinsCounted ?? '0')} {t('admin.treasury.coin')} · {active.starterName ?? ''}
          </span>
          <ConfirmAction
            label={t('admin.treasury.count.confirm')}
            title={t('admin.treasury.count.confirm')}
            description={`${grams(active.goldMgCounted ?? '0')} · ${toPersianDigits(active.coinsCounted ?? '0')} ${t('admin.treasury.coin')}`}
            busy={action.busy}
            extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
            onConfirm={async () => (await action.run(`/v1/staff/vault-counts/${active.id}/confirm`)) !== null}
          />
          <ConfirmAction
            label={t('admin.treasury.count.cancel')}
            title={t('admin.treasury.count.cancel')}
            description={t('admin.treasury.todayCount')}
            variant="danger-soft"
            busy={action.busy}
            extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
            onConfirm={async () => (await action.run(`/v1/staff/vault-counts/${active.id}/cancel`)) !== null}
          />
        </div>
      ) : (
        <details>
          <summary className="sg-t-body-strong">{t('admin.treasury.startCount')}</summary>
          <div className="admin__stack">
            <SessionSelect sessions={sessions} value={session} onChange={setSession} />
            <TextField label={t('admin.treasury.count.goldMg')} value={goldMg} onChange={(x) => setGoldMg(digitsOnly(x))} inputDir="ltr" />
            <TextField label={t('admin.treasury.count.coins')} value={coins} onChange={(x) => setCoins(digitsOnly(x))} inputDir="ltr" />
            <ConfirmAction
              label={t('admin.treasury.startCount')}
              title={t('admin.treasury.startCount')}
              description={`${grams(goldMg || '0')} · ${toPersianDigits(coins || '0')} ${t('admin.treasury.coin')}`}
              isDisabled={session === '' || goldMg === '' || coins === ''}
              busy={action.busy}
              extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
              onConfirm={async () => (await action.run('/v1/staff/vault-counts', { safeSessionId: session, goldMgCounted: goldMg, coinsCounted: coins })) !== null}
            />
          </div>
        </details>
      )}
    </div>
  );
}

function BarsPanel({ v }: { v: TreasuryView }) {
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.treasury.bars')}</h2>
      <table className="admin__table">
        <thead>
          <tr>
            <th>{t('admin.treasury.barSize')}</th>
            <th>{t('admin.treasury.barFree')}</th>
            <th>{t('admin.treasury.barReserved')}</th>
          </tr>
        </thead>
        <tbody>
          {v.deliveryBars.map((b) => (
            <tr key={b.sizeMg}>
              <td>{grams(b.sizeMg)}</td>
              <td>{b.free === 0 ? `${toPersianDigits(0)} · ${t('admin.treasury.barNone')}` : toPersianDigits(b.free)}</td>
              <td>{toPersianDigits(b.reserved)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {v.deliveryBars.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
    </div>
  );
}

function pieceDetail(p: InventoryPieceView): string {
  if (p.kind === 'COIN_BATCH') {
    return `${t('admin.treasury.batchOf')} ${toPersianDigits(p.coinCount ?? '0')} ${t('admin.treasury.coinsUnit')} · ${t('admin.treasury.seal')} ${toPersianDigits(p.sealNumber ?? '—')} · ${p.location}`;
  }
  const assay = p.assayCode ? `${t('admin.treasury.assay')} ${toPersianDigits(p.assayCode)}` : null;
  return [assay, p.lab, p.location].filter((x): x is string => !!x).join(' · ');
}

function PiecesPanel() {
  const [filter, setFilter] = useState<PieceFilter>('ALL');
  const q = useStaffQuery<InventoryPieceList>([...TREASURY_KEY, 'pieces', filter], `/v1/staff/inventory/pieces?filter=${filter}&limit=200`);
  const list = q.data;
  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.treasury.pieces')}</h2>
      <p className="sg-t-caption admin__muted">{t('admin.treasury.piecesNote')}</p>
      <SegmentedControl
        aria-label={t('admin.treasury.pieces')}
        options={PIECE_FILTERS.map((f) => ({ id: f, label: `${tDynamic(`admin.treasury.filter.${f}`)}${list ? ` ${toPersianDigits(list.counts[f])}` : ''}` }))}
        value={filter}
        onChange={(id) => setFilter(id as PieceFilter)}
      />
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !list ? (
        <LoadError />
      ) : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.treasury.col.code')}</th>
                <th>{t('admin.treasury.col.kind')}</th>
                <th>{t('admin.treasury.col.weight')}</th>
                <th>{t('admin.treasury.col.purity')}</th>
                <th>{t('admin.treasury.col.eq750')}</th>
                <th>{t('admin.treasury.col.assay')}</th>
                <th>{t('admin.treasury.col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {list.pieces.map((p) => (
                <tr key={p.id}>
                  <td className="sg-ltr">{toPersianDigits(p.code)}</td>
                  <td>{tDynamic(`admin.treasury.kind.${p.kind}`)}</td>
                  <td>{p.scaleWeightMg ? grams(p.scaleWeightMg) : `${toPersianDigits(p.coinCount ?? '0')} ${t('admin.treasury.coinsUnit')}`}</td>
                  <td>{p.purityPpt ? toPersianDigits(p.purityPpt) : '—'}</td>
                  <td>{p.eq750Mg ? grams(p.eq750Mg) : '—'}</td>
                  <td>{pieceDetail(p)}</td>
                  <td>
                    <Badge tone={STATUS_TONE[p.status]}>{tDynamic(`admin.treasury.status.${p.status}`)}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.pieces.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
        </div>
      )}
    </div>
  );
}

/** AdminTreasury (Phase 4 slice 1): KPIs, pieces, intake, daily count, delivery bars and safe log. */
export function TreasuryPage() {
  const q = useStaffQuery<{ treasury: TreasuryView }>(TREASURY_KEY, '/v1/staff/treasury', { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [TREASURY_KEY] });
  const v = q.data?.treasury;
  return (
    <AdminPage title={t('admin.treasury')}>
      <p className="sg-t-body admin__muted">{t('admin.treasury.subtitle')}</p>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError || !v ? (
        <LoadError />
      ) : (
        <>
          <CountDiffAlert v={v} />
          <Kpis v={v} />
          <PiecesPanel />
          <div className="admin__grid">
            <IntakePanel v={v} />
            <CountPanel v={v} />
            <BarsPanel v={v} />
            <SafePanel v={v} />
          </div>
        </>
      )}
    </AdminPage>
  );
}
