import {
  changeStaffRolePayloadSchema,
  createStaffPayloadSchema,
  resetStaff2faPayloadSchema,
  setManualPricePayloadSchema,
  updateSettingMoneyPayloadSchema,
  walletAdjustmentPayloadSchema,
  type ApprovalType, type StaffApprovalView, type StaffPricingChange, type StaffPricingView, type StaffShell } from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, formatToman, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Button, Dialog, TextField } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useRuleText, useTwoPersonRequired } from '../two-person.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash } from './common.js';
import { changeText, moveText } from './pricing.js';
import { quantity } from './reconcile.js';
import { HandoffPanel, roleLabel } from './staff.js';

const APPROVALS_KEY = ['staff-approvals'] as const;
/** Everything an approve / reject can change on screen. */
const INVALIDATE = ['staff-approvals', 'staff-shell', 'staff-pricing', 'staff-pricing-changes', 'staff-market', 'staff-customer', 'staff-settings'] as const;

type Tag = 'price' | 'setting' | 'journal' | 'payment' | 'staff' | 'counterparty' | 'treasury' | 'customer';

const TAG: Record<ApprovalType, Tag> = {
  UPDATE_SPREAD_FEE: 'price',
  SET_MANUAL_PRICE: 'price',
  UPDATE_SETTING_MONEY: 'setting',
  CREATE_STAFF: 'staff',
  CHANGE_STAFF_ROLE: 'staff',
  RESET_STAFF_2FA: 'staff',
  REVERSE_JOURNAL: 'journal',
  CORRECTING_JOURNAL: 'journal',
  DEPOSIT_SECOND_APPROVAL: 'payment',
  WITHDRAWAL_SECOND_APPROVAL: 'payment',
  SUSPEND_COUNTERPARTY: 'counterparty',
  UPDATE_COUNTERPARTY_CREDIT: 'counterparty',
  HEDGE_DISCREPANCY_SETTLE: 'journal',
  TREASURY_TRANSFER: 'treasury',
  RECORD_EXPENSE: 'treasury',
  CAPITAL_MOVEMENT: 'treasury',
  CARRY_FORWARD_CASE: 'treasury',
  CLOSE_BUSINESS_DAY: 'treasury',
  ADJUST_CUSTOMER_BALANCE: 'customer',
};

/** The side card's list, in the board's order. */
const RULE_KEYS: readonly MessageKey[] = [
  'admin.approvals.rule.price',
  'admin.approvals.rule.payment',
  'admin.approvals.rule.journal',
  'admin.approvals.rule.customer',
  'admin.approvals.rule.kill',
  'admin.approvals.rule.counterparty',
  'admin.approvals.rule.staff',
];

function dayClock(iso: string): string {
  const day = (d: Date) => formatTehranJalali(d, 'yyyy/MM/dd');
  const now = new Date();
  const d = day(new Date(iso));
  const prefix = d === day(now) ? t('tx.today') : d === day(new Date(now.getTime() - 86_400_000)) ? t('tx.yesterday') : d;
  return `${prefix} ${formatTehranJalali(new Date(iso), 'HH:mm')}`;
}

/** Title and detail lines of a request: pricing ones read like the pricing history rows. */
function describe(a: StaffApprovalView, change: StaffPricingChange | undefined): { title: string; details: string[] } {
  const typeLabel = t(`admin.approvals.type.${a.type}` as MessageKey);
  if (change) {
    const details: string[] = [];
    if (change.manual) details.push(fillMessage(t('admin.approvals.mid'), { amount: formatToman(BigInt(change.manual.midToman)) }));
    return { title: changeText(change), details };
  }
  if (a.type === 'SET_MANUAL_PRICE') {
    const p = setManualPricePayloadSchema.safeParse(a.payload);
    return { title: typeLabel, details: p.success ? [fillMessage(t('admin.approvals.mid'), { amount: formatToman(BigInt(p.data.midToman)) })] : [] };
  }
  if (a.type === 'CREATE_STAFF') {
    const p = createStaffPayloadSchema.safeParse(a.payload);
    return {
      title: typeLabel,
      details: p.success ? [fillMessage(t('admin.approvals.staffNew'), { name: p.data.displayName, username: p.data.username, role: roleLabel(p.data.roleCode, p.data.roleCode) })] : [],
    };
  }
  if (a.type === 'CHANGE_STAFF_ROLE') {
    const p = changeStaffRolePayloadSchema.safeParse(a.payload);
    return { title: typeLabel, details: p.success ? [fillMessage(t('admin.approvals.newRole'), { role: roleLabel(p.data.roleCode, p.data.roleCode) })] : [] };
  }
  if (a.type === 'RESET_STAFF_2FA') {
    const p = resetStaff2faPayloadSchema.safeParse(a.payload);
    return { title: typeLabel, details: p.success ? [t(p.data.newPassword ? 'admin.approvals.reset2faPw' : 'admin.approvals.reset2fa')] : [] };
  }
  if (a.type === 'UPDATE_SETTING_MONEY') {
    const p = updateSettingMoneyPayloadSchema.safeParse(a.payload);
    return { title: typeLabel, details: p.success ? [fillMessage(t('admin.approvals.settingKey'), { key: p.data.key })] : [] };
  }
  if (a.type === 'ADJUST_CUSTOMER_BALANCE') {
    const p = walletAdjustmentPayloadSchema.safeParse(a.payload);
    return {
      title: typeLabel,
      details: p.success
        ? [
            fillMessage(t(`admin.approvals.adjust.${p.data.direction}`), { amount: quantity(p.data.unit, p.data.amount) }),
            fillMessage(t('admin.approvals.adjust.customer'), { name: p.data.customerName ?? '—' }),
            fillMessage(t('admin.approvals.adjust.reason'), { reason: p.data.reason }),
          ]
        : [],
    };
  }
  return { title: typeLabel, details: [] };
}

/** How far a waiting manual price is from the current one, so the second person can judge it. */
function manualMove(a: StaffApprovalView, pricing: StaffPricingView | undefined): string | null {
  const p = a.type === 'SET_MANUAL_PRICE' ? setManualPricePayloadSchema.safeParse(a.payload) : null;
  if (!p?.success) return null;
  const i = pricing?.instruments.find((x) => x.instrument === p.data.instrumentCode);
  const current = i?.latest?.midToman ?? i?.latestTick?.midToman;
  return current ? moveText(current, p.data.midToman) : null;
}

function PendingCard({ a, change, move, mine, onFlash }: { a: StaffApprovalView; change: StaffPricingChange | undefined; move: string | null; mine: boolean; onFlash: (m: string) => void }) {
  const action = useStaffAction(APPROVALS_KEY);
  const rule = useRuleText();
  const locked = useTwoPersonRequired() && mine;
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const { title, details: lines } = describe(a, change);
  const adjustment = a.type === 'ADJUST_CUSTOMER_BALANCE' ? walletAdjustmentPayloadSchema.safeParse(a.payload) : null;
  const customerId = adjustment?.success ? adjustment.data.customerId : null;
  const details = move ? [...lines, move] : lines;

  async function decide() {
    const res =
      dialog === 'approve'
        ? await action.run(`/v1/staff/approvals/${a.id}/approve`)
        : await action.run(`/v1/staff/approvals/${a.id}/reject`, { reason: reason.trim() });
    if (res) {
      for (const key of INVALIDATE) void queryClient.invalidateQueries({ queryKey: [key] });
      const handoff = dialog === 'approve' && (a.type === 'CREATE_STAFF' || a.type === 'RESET_STAFF_2FA');
      if (handoff) void queryClient.invalidateQueries({ queryKey: ['staff-handoffs'] });
      onFlash(handoff ? t('admin.approvals.handoffReady') : dialog === 'approve' ? t('admin.approvals.approved') : t('admin.approvals.rejected'));
      setDialog(null);
    }
  }

  return (
    <article className="adm-apv" data-testid={`approval-${a.id}`}>
      <div className="adm-apv__text">
        <span className="adm-apv__meta">
          <span className="adm-tag">{t(`admin.approvals.tag.${TAG[a.type]}` as MessageKey)}</span>
          <span className="adm-caption">{dayClock(a.createdAt)}</span>
        </span>
        <h2 className="adm-apv__title">{title}</h2>
        <span className="adm-apv__details">
          {details.map((d) => (
            <span key={d}>{d}</span>
          ))}
          <span>{fillMessage(t('admin.approvals.maker'), { name: a.makerName })}</span>
        </span>
        {a.type === 'ADJUST_CUSTOMER_BALANCE' && customerId ? (
          <Link to="/customers/$id" params={{ id: customerId }} className="adm-tbl__link">
            {t('admin.approvals.adjust.open')}
          </Link>
        ) : null}
        {mine ? <span className="adm-caption">{rule('admin.approvals.own')}</span> : null}
      </div>
      <div className="adm-actions adm-actions--nowrap">
        <button type="button" className="adm-btn adm-btn--danger-soft" disabled={locked} onClick={() => setDialog('reject')}>
          <I.CloseIcon />
          <span>{t('admin.approvals.reject')}</span>
        </button>
        <button type="button" className="adm-btn adm-btn--primary" disabled={locked} onClick={() => setDialog('approve')}>
          <I.CheckIcon />
          <span>{t('admin.approvals.approve')}</span>
        </button>
      </div>
      <Dialog
        isOpen={dialog !== null}
        onOpenChange={(open) => (open ? undefined : setDialog(null))}
        role="alertdialog"
        title={dialog === 'approve' ? t('admin.approvals.approveTitle') : t('admin.approvals.rejectTitle')}
        description={dialog === 'approve' ? [title, ...details, t('admin.approvals.approveText')].join(' · ') : title}
        footerRow
        footer={
          <>
            <Button variant="secondary" onPress={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={dialog === 'approve' ? 'primary' : 'danger'}
              loading={action.busy}
              isDisabled={action.busy || (dialog === 'reject' && reason.trim().length === 0)}
              onPress={() => void decide()}
            >
              {dialog === 'approve' ? t('admin.approvals.approve') : t('admin.approvals.reject')}
            </Button>
          </>
        }
      >
        {dialog === 'reject' ? <TextField label={t('admin.approvals.rejectReason')} value={reason} onChange={setReason} /> : null}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </Dialog>
    </article>
  );
}

function RecentCard({ rows, changes }: { rows: StaffApprovalView[]; changes: Map<string, StaffPricingChange> }) {
  return (
    <AdmCard titleId="ah-t" title={t('admin.approvals.recent')} flushTable>
      {rows.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.approvals.recentEmpty')}</p>
      ) : (
        <div className="adm-hscroll">
          <table className="adm-tbl" aria-label={t('admin.approvals.recentAria')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.approvals.col.request')}</th>
                <th scope="col">{t('admin.approvals.col.maker')}</th>
                <th scope="col">{t('admin.approvals.col.checker')}</th>
                <th scope="col">{t('admin.approvals.col.result')}</th>
                <th scope="col" className="adm-o1">{t('admin.approvals.col.time')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>{describe(a, changes.get(a.id)).title}</td>
                  <td>{a.makerName}</td>
                  <td>{a.checkerName ?? '—'}</td>
                  <td>
                    <StatusDot tone={a.state === 'APPROVED' ? 'success' : 'danger'}>{t(`admin.approvals.result.${a.state === 'APPROVED' ? 'APPROVED' : 'REJECTED'}` as const)}</StatusDot>
                  </td>
                  <td className="adm-o1">{dayClock(a.decidedAt ?? a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdmCard>
  );
}

function RulesCard() {
  const required = useTwoPersonRequired();
  return (
    <AdmCard titleId="ar-t" title={t('admin.approvals.rules')}>
      <div className="adm-card__body adm-apv-rules">
        {required ? (
          <>
            {RULE_KEYS.map((k) => (
              <div key={k} className="adm-apv-rules__item">
                <I.InfoIcon />
                <span>{t(k)}</span>
              </div>
            ))}
            <p className="adm-caption">{t('admin.approvals.rulesNote')}</p>
          </>
        ) : (
          <Alert tone="warning" title={t('admin.one.notice')}>
            {t('admin.one.noticeText')}
          </Alert>
        )}
      </div>
    </AdmCard>
  );
}

export function ApprovalsPage() {
  const pending = useStaffQuery<{ approvals: StaffApprovalView[] }>([...APPROVALS_KEY, 'PENDING'], '/v1/staff/approvals?state=PENDING', { refetchIntervalMs: 15_000 });
  const all = useStaffQuery<{ approvals: StaffApprovalView[] }>([...APPROVALS_KEY, 'ALL'], '/v1/staff/approvals', { refetchIntervalMs: 30_000 });
  const changes = useStaffQuery<{ changes: StaffPricingChange[] }>(['staff-pricing-changes'], '/v1/staff/pricing/changes');
  const pricing = useStaffQuery<{ pricing: StaffPricingView }>(['staff-pricing'], '/v1/staff/pricing', { refetchIntervalMs: 15_000 });
  const shell = useStaffQuery<{ shell: StaffShell }>(['staff-shell'], '/v1/staff/dashboard/shell', { refetchIntervalMs: 30_000 });
  const flash = useFlash();
  const rule = useRuleText();
  const required = useTwoPersonRequired();
  const me = shell.data?.shell.staff.id;
  const byId = new Map((changes.data?.changes ?? []).map((c) => [c.id, c]));
  const open = pending.data?.approvals ?? [];
  const forMe = open.filter((a) => !required || a.makerId !== me).length;
  const decided = (all.data?.approvals ?? []).filter((a) => a.state !== 'PENDING').slice(0, 10);

  return (
    <>
      <AdmPageHead
        title={t('admin.nav.approvals')}
        subtitle={rule('admin.approvals.subtitle')}
        extra={forMe > 0 ? <StatusDot tone="warning">{fillMessage(t('admin.approvals.waiting'), { n: toPersianDigits(forMe) })}</StatusDot> : null}
      />
      <HandoffPanel />
      <div className="adm-split">
        <div className="adm-stack">
          {pending.isLoading ? <TableSkeleton /> : null}
          {pending.error ? <LoadError error={pending.error} /> : null}
          {pending.data && open.length === 0 ? <p className="adm-empty adm-card adm-card__body">{t('admin.approvals.none')}</p> : null}
          {open.map((a) => (
            <PendingCard key={a.id} a={a} change={byId.get(a.id)} move={manualMove(a, pricing.data?.pricing)} mine={a.makerId === me} onFlash={flash.show} />
          ))}
          <RecentCard rows={decided} changes={byId} />
        </div>
        <div className="adm-stack">
          <RulesCard />
        </div>
      </div>
      <Flash message={flash.message} />
    </>
  );
}
