import {
  newIdempotencyKey,
  staffHandoffRevealSchema,
  staffUsernameSchema,
  type StaffHandoffReveal,
  type StaffManagementView,
  type StaffMember,
} from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, hasMessage, normaliseDigits, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Button, Dialog, TextField } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ApiError, staffApi, useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useRuleText, wasApplied } from '../two-person.js';
import { AdmCard, AdmPageHead, Flash, initials, LoadError, StatusDot, TableSkeleton, useFlash, type StatusDotTone } from './common.js';
import { ago } from './dashboard.js';
import { Select } from './orders.js';
import { NumberInput, Rule } from './settings.js';

const STAFF_KEY = ['staff-staff'] as const;
const HANDOFFS_KEY = ['staff-handoffs'] as const;

/** Persian name of a role: the board's long form in the table, short in the matrix header. */
export function roleLabel(code: string, fallback: string, short = false): string {
  const key = `admin.staff.${short ? 'roleShort' : 'role'}.${code}`;
  return hasMessage(key) ? t(key as MessageKey) : fallback;
}

function permLabel(code: string): string {
  const key = `admin.staff.perm.${code}`;
  return hasMessage(key) ? t(key as MessageKey) : code;
}

/** The friendly text of a refused staff action (`CODE: message` from useStaffAction). */
export function staffError(raw: string | null): string | null {
  if (!raw) return null;
  const code = raw.split(':')[0] ?? '';
  const key = `admin.staff.err.${code}`;
  return hasMessage(key) ? t(key as MessageKey) : t('admin.staff.err.other');
}

/** The status cell: disabled, locked, no 2FA and a pending password change come before "active". */
export function memberStatus(m: StaffMember): { tone: StatusDotTone; text: string } {
  if (m.status === 'DISABLED') return { tone: 'neutral', text: t('admin.staff.status.disabled') };
  if (m.lockedUntil) return { tone: 'danger', text: t('admin.staff.status.locked') };
  if (!m.totpEnabled) return { tone: 'warning', text: t('admin.staff.status.no2fa') };
  if (m.mustChangePassword) return { tone: 'warning', text: t('admin.staff.status.mustChange') };
  return { tone: 'success', text: t('admin.staff.status.active') };
}

export function lastSeenText(iso: string | null, nowIso: string): string {
  if (!iso) return '—';
  return Date.parse(nowIso) - Date.parse(iso) < 60_000 ? t('admin.staff.now') : ago(iso, nowIso);
}

type Act = { kind: 'role' | 'disable' | 'enable' | 'reset'; member: StaffMember };

/** AdminStaff board: members, the read-only role matrix and sign-in security. */
export function StaffPage() {
  const rule = useRuleText();
  const q = useStaffQuery<{ staff: StaffManagementView }>(STAFF_KEY, '/v1/staff/staff', { refetchIntervalMs: 30_000 });
  const flash = useFlash();
  const [adding, setAdding] = useState(false);
  const [act, setAct] = useState<Act | null>(null);

  if (q.isLoading) {
    return (
      <>
        <AdmPageHead title={t('admin.nav.staff')} subtitle={t('admin.staff.subtitle')} />
        <TableSkeleton />
      </>
    );
  }
  if (!q.data?.staff) {
    return (
      <>
        <AdmPageHead title={t('admin.nav.staff')} subtitle={t('admin.staff.subtitle')} />
        <LoadError error={q.error} />
      </>
    );
  }
  const v = q.data.staff;
  const nowIso = new Date().toISOString();

  return (
    <>
      <AdmPageHead title={t('admin.nav.staff')} subtitle={t('admin.staff.subtitle')} />
      <HandoffPanel />
      <div className="adm-split">
        <div className="adm-stack">
          <AdmCard
            titleId="sf-t"
            title={t('admin.staff.members')}
            flushTable
            actions={
              <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={() => setAdding(true)}>
                <I.PlusIcon />
                <span>{t('admin.staff.add')}</span>
              </button>
            }
          >
            <div className="adm-hscroll">
              <table className="adm-tbl" aria-label={t('admin.staff.members')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.staff.col.name')}</th>
                    <th scope="col">{t('admin.staff.col.role')}</th>
                    <th scope="col" className="adm-o1">
                      {t('admin.staff.col.twofa')}
                    </th>
                    <th scope="col" className="adm-o2">
                      {t('admin.staff.col.last')}
                    </th>
                    <th scope="col">{t('admin.staff.col.status')}</th>
                    <th scope="col" className="adm-tbl__end adm-staff__opts-col" />
                  </tr>
                </thead>
                <tbody>
                  {v.members.map((m) => {
                    const status = memberStatus(m);
                    const pendingRole = m.pending.some((p) => p.type === 'CHANGE_STAFF_ROLE');
                    const pendingReset = m.pending.some((p) => p.type === 'RESET_STAFF_2FA');
                    return (
                      <tr key={m.id} data-testid={`staff-${m.username}`}>
                        <td>
                          <span className="adm-staff__who">
                            <span className="adm-staff__avatar" aria-hidden="true">
                              {initials(m.displayName)}
                            </span>
                            <span className="adm-staff__name">{m.displayName}</span>
                          </span>
                        </td>
                        <td>{roleLabel(m.roleCode, m.roleName)}</td>
                        <td className="adm-o1">
                          <StatusDot tone={m.totpEnabled ? 'success' : 'danger'}>{m.totpEnabled ? t('admin.staff.on') : t('admin.staff.off')}</StatusDot>
                        </td>
                        <td className="adm-o2">{lastSeenText(m.lastSeenAt, nowIso)}</td>
                        <td>
                          <span className="adm-staff__status">
                            <StatusDot tone={status.tone}>{status.text}</StatusDot>
                            {pendingRole ? <span className="adm-caption">{t('admin.staff.pendingRole')}</span> : null}
                            {pendingReset ? <span className="adm-caption">{t('admin.staff.pendingReset')}</span> : null}
                          </span>
                        </td>
                        <td className="adm-tbl__end">
                          <RowMenu member={m} self={m.id === v.viewerId} onPick={setAct} />
                        </td>
                      </tr>
                    );
                  })}
                  {v.pendingNew.map((p) => (
                    <tr key={p.approvalId} data-testid={`staff-pending-${p.username}`}>
                      <td>
                        <span className="adm-staff__who">
                          <span className="adm-staff__avatar" aria-hidden="true">
                            {initials(p.displayName)}
                          </span>
                          <span className="adm-staff__name">{p.displayName}</span>
                        </span>
                      </td>
                      <td>{roleLabel(p.roleCode, p.roleCode)}</td>
                      <td className="adm-o1">—</td>
                      <td className="adm-o2">—</td>
                      <td>
                        <StatusDot tone="warning">{t('admin.staff.status.pending')}</StatusDot>
                      </td>
                      <td className="adm-tbl__end" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AdmCard>

          <AdmCard titleId="rm-t" title={t('admin.staff.roles')} caption={rule('admin.staff.roles.caption')} flushTable>
            <div className="adm-hscroll">
              <table className="adm-tbl adm-staff__matrix" aria-label={t('admin.staff.roles')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.staff.perm')}</th>
                    {v.roles.map((r) => (
                      <th key={r.code} scope="col">
                        {roleLabel(r.code, r.name, true)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {v.permissions.map((p) => (
                    <tr key={p}>
                      <td>{permLabel(p)}</td>
                      {v.roles.map((r) =>
                        r.permissions.includes(p) ? (
                          <td key={r.code}>
                            <span role="img" aria-label={t('admin.staff.has')} className="adm-staff__yes">
                              <I.CheckIcon />
                            </span>
                          </td>
                        ) : (
                          <td key={r.code}>
                            <span aria-label={t('admin.staff.hasNot')} className="adm-staff__no">
                              —
                            </span>
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AdmCard>
        </div>
        <div className="adm-stack">
          <SecurityCard key={JSON.stringify(v.security)} security={v.security} onFlash={flash.show} />
        </div>
      </div>
      {adding ? <AddDialog roles={v.roles} onClose={() => setAdding(false)} onFlash={flash.show} /> : null}
      {act?.kind === 'role' ? <RoleDialog member={act.member} roles={v.roles} onClose={() => setAct(null)} onFlash={flash.show} /> : null}
      {act?.kind === 'disable' || act?.kind === 'enable' ? (
        <StatusDialog member={act.member} enable={act.kind === 'enable'} onClose={() => setAct(null)} onFlash={flash.show} />
      ) : null}
      {act?.kind === 'reset' ? <ResetDialog member={act.member} onClose={() => setAct(null)} onFlash={flash.show} /> : null}
      <Flash message={flash.message} />
    </>
  );
}

/** The board's "⋯" button: role, disable or enable, 2FA reset. Not on the viewer's own row. */
function RowMenu({ member, self, onPick }: { member: StaffMember; self: boolean; onPick: (a: Act) => void }) {
  // fixed to the window: the table's scroll box would clip a menu placed inside it
  const [open, setOpen] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : e.type !== 'mousedown' || !ref.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  const label = fillMessage(t('admin.staff.options'), { name: member.displayName });
  const pick = (kind: Act['kind']) => {
    setOpen(null);
    onPick({ kind, member });
  };
  const pendingRole = member.pending.some((p) => p.type === 'CHANGE_STAFF_ROLE');
  const pendingReset = member.pending.some((p) => p.type === 'RESET_STAFF_2FA');
  return (
    <div className="adm-staff__menu-wrap" ref={ref}>
      <button
        type="button"
        className="adm-iconbtn"
        aria-label={label}
        title={self ? t('admin.staff.err.FORBIDDEN') : label}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        disabled={self}
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          setOpen((o) => (o ? null : { top: b.bottom + 4, left: b.left }));
        }}
      >
        <I.MoreIcon />
      </button>
      {open ? (
        <div className="adm-staff__menu" role="menu" aria-label={label} style={{ top: open.top, left: open.left }}>
          <button type="button" role="menuitem" disabled={pendingRole} onClick={() => pick('role')}>
            {t('admin.staff.act.role')}
          </button>
          {member.status === 'ACTIVE' ? (
            <button type="button" role="menuitem" onClick={() => pick('disable')}>
              {t('admin.staff.act.disable')}
            </button>
          ) : (
            <button type="button" role="menuitem" onClick={() => pick('enable')}>
              {t('admin.staff.act.enable')}
            </button>
          )}
          <button type="button" role="menuitem" disabled={pendingReset} onClick={() => pick('reset')}>
            {t('admin.staff.act.reset')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function AddDialog({ roles, onClose, onFlash }: { roles: StaffManagementView['roles']; onClose: () => void; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState(roles[0]?.code ?? '');
  const action = useStaffAction([...STAFF_KEY]);
  const user = staffUsernameSchema.safeParse(username);
  const ready = name.trim().length >= 2 && user.success && role !== '';

  async function submit() {
    if (!ready || !user.success) return;
    const res = await action.run('/v1/staff/staff', { username: user.data, displayName: name.trim(), roleCode: role });
    if (res) {
      if (wasApplied(res)) void queryClient.invalidateQueries({ queryKey: HANDOFFS_KEY });
      onFlash(t(wasApplied(res) ? 'admin.approvals.handoffReady' : 'admin.staff.sent'));
      onClose();
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('admin.staff.add')}
      description={rule('admin.staff.add.text')}
      footerRow
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={action.busy} isDisabled={!ready || action.busy} onPress={() => void submit()}>
            {rule('admin.staff.submit')}
          </Button>
        </>
      }
    >
      <div className="adm-dialog-body">
        <TextField label={t('admin.staff.add.name')} value={name} onChange={setName} />
        <TextField
          label={t('admin.staff.add.username')}
          description={t('admin.staff.add.username.hint')}
          value={username}
          onChange={setUsername}
          inputDir="ltr"
          {...(username && !user.success ? { isInvalid: true, errorMessage: t('admin.staff.add.username.hint') } : {})}
        />
        <div className="adm-field">
          <span className="adm-field__label">{t('admin.staff.add.role')}</span>
          <Select width={240} label={t('admin.staff.add.role')} value={role} onChange={setRole}>
            {roles.map((r) => (
              <option key={r.code} value={r.code}>
                {roleLabel(r.code, r.name)}
              </option>
            ))}
          </Select>
        </div>
        {action.error ? <Alert tone="danger" title={staffError(action.error) ?? ''} /> : null}
      </div>
    </Dialog>
  );
}

function RoleDialog({ member, roles, onClose, onFlash }: { member: StaffMember; roles: StaffManagementView['roles']; onClose: () => void; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const [role, setRole] = useState(member.roleCode);
  const action = useStaffAction([...STAFF_KEY]);

  async function submit() {
    const res = await action.run(`/v1/staff/staff/${member.id}/role`, { roleCode: role });
    if (res) {
      onFlash(t(wasApplied(res) ? 'admin.one.applied' : 'admin.staff.sent'));
      onClose();
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={fillMessage(t('admin.staff.role.title'), { name: member.displayName })}
      description={rule('admin.staff.role.text')}
      footerRow
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={action.busy} isDisabled={role === member.roleCode || action.busy} onPress={() => void submit()}>
            {rule('admin.staff.submit')}
          </Button>
        </>
      }
    >
      <div className="adm-dialog-body">
        <Select width={240} label={t('admin.staff.add.role')} value={role} onChange={setRole}>
          {roles.map((r) => (
            <option key={r.code} value={r.code}>
              {roleLabel(r.code, r.name)}
            </option>
          ))}
        </Select>
        {action.error ? <Alert tone="danger" title={staffError(action.error) ?? ''} /> : null}
      </div>
    </Dialog>
  );
}

function StatusDialog({ member, enable, onClose, onFlash }: { member: StaffMember; enable: boolean; onClose: () => void; onFlash: (m: string) => void }) {
  const action = useStaffAction([...STAFF_KEY]);

  async function submit() {
    const res = await action.run(`/v1/staff/staff/${member.id}/${enable ? 'enable' : 'disable'}`);
    if (res) {
      onFlash(enable ? t('admin.staff.enabled') : t('admin.staff.disabled'));
      onClose();
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => (open ? undefined : onClose())}
      role="alertdialog"
      title={fillMessage(t(enable ? 'admin.staff.enable.title' : 'admin.staff.disable.title'), { name: member.displayName })}
      description={t(enable ? 'admin.staff.enable.text' : 'admin.staff.disable.text')}
      footerRow
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant={enable ? 'primary' : 'danger'} loading={action.busy} isDisabled={action.busy} onPress={() => void submit()}>
            {t(enable ? 'admin.staff.act.enable' : 'admin.staff.act.disable')}
          </Button>
        </>
      }
    >
      {action.error ? (
        <div className="adm-dialog-body">
          <Alert tone="danger" title={staffError(action.error) ?? ''} />
        </div>
      ) : null}
    </Dialog>
  );
}

function ResetDialog({ member, onClose, onFlash }: { member: StaffMember; onClose: () => void; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const queryClient = useQueryClient();
  const [newPassword, setNewPassword] = useState(false);
  const action = useStaffAction([...STAFF_KEY]);

  async function submit() {
    const res = await action.run(`/v1/staff/staff/${member.id}/reset-2fa`, { newPassword });
    if (res) {
      if (wasApplied(res)) void queryClient.invalidateQueries({ queryKey: HANDOFFS_KEY });
      onFlash(t(wasApplied(res) ? 'admin.approvals.handoffReady' : 'admin.staff.sent'));
      onClose();
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={fillMessage(t('admin.staff.reset.title'), { name: member.displayName })}
      description={rule('admin.staff.reset.text')}
      footerRow
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={action.busy} isDisabled={action.busy} onPress={() => void submit()}>
            {rule('admin.staff.submit')}
          </Button>
        </>
      }
    >
      <div className="adm-dialog-body">
        <label className="adm-choice">
          <input type="checkbox" checked={newPassword} onChange={(e) => setNewPassword(e.target.checked)} />
          <span>{t('admin.staff.reset.password')}</span>
        </label>
        {action.error ? <Alert tone="danger" title={staffError(action.error) ?? ''} /> : null}
      </div>
    </Dialog>
  );
}

/** Sign-in security. 2FA is always required (shown on, locked); the rest apply at once. */
function SecurityCard({ security, onFlash }: { security: StaffManagementView['security']; onFlash: (m: string) => void }) {
  const [ip, setIp] = useState(security.ipAllowlistEnforced);
  const [idle, setIdle] = useState(toPersianDigits(security.idleLogoutMinutes));
  const [lock, setLock] = useState(toPersianDigits(security.lockoutAttempts));
  const action = useStaffAction([...STAFF_KEY]);
  const num = (s: string): number | null => {
    const d = normaliseDigits(s).trim();
    return /^[0-9]{1,5}$/.test(d) ? Number(d) : null;
  };
  const idleN = num(idle);
  const lockN = num(lock);
  const idleBad = idleN === null || idleN < 5 || idleN > 1440;
  const lockBad = lockN === null || lockN < 3 || lockN > 20;
  const body: Record<string, number | boolean> = {};
  if (!idleBad && idleN !== security.idleLogoutMinutes) body['idleLogoutMinutes'] = idleN;
  if (!lockBad && lockN !== security.lockoutAttempts) body['lockoutAttempts'] = lockN;
  if (ip !== security.ipAllowlistEnforced) body['ipAllowlistEnforced'] = ip;
  const changed = Object.keys(body).length > 0;

  async function save() {
    if (!changed || idleBad || lockBad) return;
    const res = await action.run('/v1/staff/staff/security', body);
    if (res) onFlash(t('admin.staff.sec.saved'));
  }

  return (
    <AdmCard
      titleId="sc-t"
      title={t('admin.staff.sec')}
      actions={
        <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={!changed || idleBad || lockBad || action.busy} onClick={() => void save()}>
          <span>{t('admin.staff.sec.save')}</span>
        </button>
      }
    >
      <div className="adm-card__body adm-card__body--flush">
        <Rule title="admin.staff.sec.2fa" hint="admin.staff.sec.2fa.hint">
          <label className="adm-switch">
            <input type="checkbox" role="switch" className="adm-switch__input" aria-label={t('admin.staff.sec.2fa.aria')} checked disabled readOnly />
            <span className="adm-switch__track" aria-hidden="true">
              <span className="adm-switch__knob" />
            </span>
          </label>
        </Rule>
        <Rule title="admin.staff.sec.ip" hint="admin.staff.sec.ip.hint">
          <label className="adm-switch">
            <input type="checkbox" role="switch" className="adm-switch__input" aria-label={t('admin.staff.sec.ip.aria')} checked={ip} onChange={(e) => setIp(e.target.checked)} />
            <span className="adm-switch__track" aria-hidden="true">
              <span className="adm-switch__knob" />
            </span>
          </label>
        </Rule>
        <Rule id="sto" title="admin.staff.sec.idle">
          <NumberInput id="sto" width={120} unit={t('admin.staff.sec.minutes')} label={t('admin.staff.sec.idle')} value={idle} invalid={idleBad} disabled={false} onChange={setIdle} />
        </Rule>
        <Rule id="lck" title="admin.staff.sec.lock">
          <NumberInput id="lck" width={100} unit={t('admin.staff.sec.times')} label={t('admin.staff.sec.lock')} value={lock} invalid={lockBad} disabled={false} onChange={setLock} />
        </Rule>
        {idleBad || lockBad ? <Alert tone="danger" title={t('admin.staff.sec.invalid')} /> : null}
        {action.error ? <Alert tone="danger" title={staffError(action.error) ?? ''} /> : null}
      </div>
    </AdmCard>
  );
}

/**
 * Sign-in details the viewer approved and has not read. Shown on Staff and on Approvals (the
 * approver may not have the staff permission). Each can be read once; nothing is cached.
 */
export function HandoffPanel() {
  const q = useStaffQuery<{ handoffs: StaffManagementView['handoffs'] }>(HANDOFFS_KEY, '/v1/staff/staff/handoffs', { refetchIntervalMs: 30_000 });
  const queryClient = useQueryClient();
  const [shown, setShown] = useState<{ name: string; details: StaffHandoffReveal['details'] | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = q.data?.handoffs ?? [];

  async function reveal(id: string, name: string) {
    setBusy(id);
    try {
      const res = staffHandoffRevealSchema.parse(await staffApi(`/v1/staff/staff/handoffs/${id}/reveal`, { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() }));
      setShown({ name, details: res.details ?? null });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setShown({ name, details: null });
    } finally {
      setBusy(null);
    }
  }

  function close() {
    setShown(null);
    void queryClient.invalidateQueries({ queryKey: HANDOFFS_KEY });
  }

  if (list.length === 0 && !shown) return null;
  return (
    <>
      {list.length > 0 ? (
        <AdmCard titleId="ho-t" title={t('admin.staff.handoff.title')} caption={t('admin.staff.handoff.caption')} testId="staff-handoffs">
          <div className="adm-card__body adm-card__body--flush">
            {list.map((h) => (
              <div key={h.id} className="adm-rule">
                <div className="adm-rule__text">
                  <span className="adm-rule__title">{fillMessage(t(`admin.staff.handoff.${h.kind}`), { name: h.displayName })}</span>
                  <p className="adm-rule__hint">{fillMessage(t('admin.staff.handoff.until'), { time: formatTehranJalali(new Date(h.expiresAt), 'yyyy/MM/dd HH:mm') })}</p>
                </div>
                <div className="adm-rule__control">
                  <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy !== null} onClick={() => void reveal(h.id, h.displayName)}>
                    <I.EyeIcon />
                    <span>{t('admin.staff.handoff.show')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </AdmCard>
      ) : null}
      {shown ? (
        <Dialog
          isOpen
          onOpenChange={(open) => (open ? undefined : close())}
          role="alertdialog"
          title={fillMessage(t('admin.staff.handoff.dialog'), { name: shown.name })}
          footer={<Button onPress={close}>{t('admin.staff.handoff.close')}</Button>}
        >
          <div className="adm-dialog-body">
            {shown.details ? (
              <>
                <Alert tone="warning" title={t('admin.staff.handoff.warn')} />
                <dl className="adm-staff__secret">
                  <dt>{t('admin.staff.handoff.username')}</dt>
                  <dd dir="ltr">{shown.details.username}</dd>
                  {shown.details.password ? (
                    <>
                      <dt>{t('admin.staff.handoff.password')}</dt>
                      <dd dir="ltr" data-testid="handoff-password">
                        {shown.details.password}
                      </dd>
                    </>
                  ) : null}
                  <dt>{t('admin.staff.handoff.secret')}</dt>
                  <dd dir="ltr" data-testid="handoff-secret">
                    {shown.details.totpSecret}
                  </dd>
                </dl>
                <p className="adm-caption">{t('admin.staff.handoff.secretHint')}</p>
                {shown.details.password ? <p className="adm-caption">{t('admin.staff.handoff.mustChange')}</p> : null}
              </>
            ) : (
              <Alert tone="danger" title={t('admin.staff.handoff.gone')} />
            )}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
