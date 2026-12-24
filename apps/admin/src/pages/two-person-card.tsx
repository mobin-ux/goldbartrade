import type { TwoPersonRuleView } from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, normaliseDigits, t } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdmCard, LoadError, StatusDot, TableSkeleton } from './common.js';

const RULE_KEY = ['staff-two-person'] as const;
const PATH = '/v1/staff/settings/two-person';

/** The general manager's switch for the two-person rule (P1-15). Everyone sees it; only they can move it. */
export function TwoPersonCard({ onFlash }: { onFlash: (m: string) => void }) {
  const rule = useStaffQuery<{ twoPerson: TwoPersonRuleView }>(RULE_KEY, PATH);
  const [asking, setAsking] = useState(false);
  const v = rule.data?.twoPerson;
  return (
    <AdmCard titleId="s-two" title={t('admin.set.nav.twoPerson')} testId="two-person">
      <div className="adm-card__body adm-card__body--flush">
        {rule.isPending ? <TableSkeleton /> : null}
        {rule.isError ? <LoadError error={rule.error} /> : null}
        {v ? (
          <div className="adm-rule">
            <div className="adm-rule__text">
              <span className="adm-rule__title">{t('admin.set.two.title')}</span>
              <p className="adm-rule__hint">{t(v.required ? 'admin.set.two.hintOn' : 'admin.set.two.hintOff')}</p>
              {v.changedAt && v.changedByName ? (
                <p className="adm-rule__hint">{fillMessage(t('admin.set.two.changed'), { name: v.changedByName, time: formatTehranJalali(new Date(v.changedAt)) })}</p>
              ) : null}
              {v.canChange ? null : <p className="adm-rule__hint">{t('admin.set.two.only')}</p>}
            </div>
            <div className="adm-rule__control">
              <StatusDot tone={v.required ? 'success' : 'warning'}>{t(v.required ? 'admin.set.two.on' : 'admin.set.two.off')}</StatusDot>
              <label className="adm-switch">
                <input type="checkbox" role="switch" className="adm-switch__input" aria-label={t('admin.set.two.title')} checked={v.required} disabled={!v.canChange} onChange={() => setAsking(true)} />
                <span className="adm-switch__track" aria-hidden="true">
                  <span className="adm-switch__knob" />
                </span>
              </label>
            </div>
          </div>
        ) : null}
      </div>
      {asking && v ? <ChangeDialog turnOn={!v.required} onClose={() => setAsking(false)} onFlash={onFlash} /> : null}
    </AdmCard>
  );
}

function ChangeDialog({ turnOn, onClose, onFlash }: { turnOn: boolean; onClose: () => void; onFlash: (m: string) => void }) {
  const action = useStaffAction(RULE_KEY);
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const totp = normaliseDigits(code).replace(/\D/g, '');
  const refused = action.error?.split(':')[0];

  async function submit() {
    const res = await action.run(PATH, turnOn ? { required: true } : { required: false, totp });
    if (res === null) return setCode('');
    // every page words itself by the rule, and what waits for approval may now be decided by its maker
    for (const key of ['staff-shell', 'staff-approvals', 'staff-withdrawals', 'staff-deposits']) void queryClient.invalidateQueries({ queryKey: [key] });
    onFlash(t(turnOn ? 'admin.set.two.onFlash' : 'admin.set.two.offFlash'));
    onClose();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      role="alertdialog"
      className="adm-dlg"
      title={t(turnOn ? 'admin.set.two.onTitle' : 'admin.set.two.offTitle')}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className={`adm-btn ${turnOn ? 'adm-btn--primary' : 'adm-btn--danger'}`} disabled={action.busy || (!turnOn && totp.length !== 6)} onClick={() => void submit()}>
            {t(turnOn ? 'admin.set.two.onConfirm' : 'admin.set.two.offConfirm')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t(turnOn ? 'admin.set.two.onText' : 'admin.set.two.offText')}</p>
        {turnOn ? null : (
          <>
            <p className="adm-dlg__text">{t('admin.set.two.offKeeps')}</p>
            <div className="adm-field">
              <label htmlFor="two-totp" className="adm-field__label">
                {t('admin.login.totp')}
              </label>
              <div className="adm-inp">
                <input id="two-totp" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
            </div>
          </>
        )}
        {action.error ? <Alert tone="danger" title={refused === 'OTP_INVALID' || refused === 'ACCOUNT_LOCKED' ? t(`admin.err.${refused}`) : action.error} /> : null}
      </div>
    </Dialog>
  );
}
