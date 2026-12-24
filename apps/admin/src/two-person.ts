import type { StaffShell } from '@sharghi/contracts';
import { t, type MessageKey } from '@sharghi/i18n';
import { useStaffQuery } from './api.js';

/** The texts that promise a second person, and what they say while the general manager has turned that off (P1-15). */
const ONE_PERSON = {
  'admin.set.subtitle': 'admin.set.subtitle.one',
  'admin.set.save': 'admin.one.save',
  'admin.set.dlv.fee.hint': 'admin.set.dlv.fee.hint.one',
  'admin.set.single.hint': 'admin.set.single.hint.one',
  'admin.counterparties.creditHint': 'admin.one.afterApproval',
  'admin.counterparties.suspendText': 'admin.counterparties.suspendText.one',
  'admin.counterparties.reactivateText': 'admin.one.afterApproval',
  'admin.counterparties.saveForSecond': 'admin.one.save',
  'admin.treasury.safeRequested': 'admin.treasury.safeRequested.one',
  'admin.treasury.safeConfirm': 'admin.treasury.safeConfirm.one',
  'admin.treasury.safeNote': 'admin.treasury.safeNote.one',
  'admin.treasury.noOpenSession': 'admin.treasury.noOpenSession.one',
  'admin.treasury.count.awaitingText': 'admin.treasury.count.awaitingText.one',
  'admin.treasury.count.started': 'admin.treasury.count.started.one',
  'admin.treasury.count.awaiting': 'admin.treasury.count.awaiting.one',
  'admin.wd.rule.second': 'admin.wd.rule.second.one',
  'admin.pricing.submitSecond': 'admin.one.apply',
  'admin.pricing.manualText': 'admin.pricing.manualText.one',
  'admin.approvals.subtitle': 'admin.approvals.subtitle.one',
  'admin.approvals.own': 'admin.approvals.own.one',
  'admin.staff.roles.caption': 'admin.staff.roles.caption.one',
  'admin.staff.add.text': 'admin.staff.add.text.one',
  'admin.staff.submit': 'admin.one.save',
  'admin.staff.role.text': 'admin.one.afterApproval',
  'admin.staff.reset.text': 'admin.staff.reset.text.one',
  'admin.orderDetail.reversalNote': 'admin.orderDetail.reversalNote.one',
  'admin.reconcile.intro': 'admin.reconcile.intro.one',
  'admin.reconcile.closeDayHint': 'admin.reconcile.closeDayHint.one',
  'admin.reconcile.correctHint': 'admin.reconcile.correctHint.one',
  'admin.balance.otherHint': 'admin.balance.otherHint.one',
  'admin.finance.policies.submit': 'admin.one.save',
} as const satisfies Partial<Record<MessageKey, MessageKey>>;

/** Whether a second person is needed; yes until the server says otherwise. */
export function useTwoPersonRequired(): boolean {
  const shell = useStaffQuery<{ shell: StaffShell }>(['staff-shell'], '/v1/staff/dashboard/shell', { refetchIntervalMs: 30_000 });
  return shell.data?.shell.twoPersonRequired !== false;
}

/** `t`, but true to the rule as it stands. Only wording: what happens is the server's decision. */
export function useRuleText(): (key: MessageKey) => string {
  const required = useTwoPersonRequired();
  return (key) => t(required || !(key in ONE_PERSON) ? key : ONE_PERSON[key as keyof typeof ONE_PERSON]);
}

/** Whether the signed-in member holds a permission. It only hides what the server would refuse. */
export function useCan(permission: string): boolean {
  const me = useStaffQuery<{ staff?: { permissions?: string[] } }>(['staff-me'], '/v1/staff/auth/me');
  return me.data?.staff?.permissions?.includes(permission) ?? false;
}

/** Did the server carry the request out at once (nobody else had to approve it)? */
export function wasApplied(res: Record<string, unknown>): boolean {
  const list = (Array.isArray(res['approvals']) ? res['approvals'] : [res['approval']]) as Array<{ state?: unknown } | null | undefined>;
  return list.length > 0 && list.every((a) => a?.state === 'APPROVED');
}

/** The flash after a request: applied at once, or `sent` to the second person. */
export const sentOrApplied = (res: Record<string, unknown>, sent: MessageKey): string => t(wasApplied(res) ? 'admin.one.applied' : sent);
