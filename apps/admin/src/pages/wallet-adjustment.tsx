import { WALLET_ADJUSTMENT_UNITS, type StaffWalletAdjustment, type Wallet, type WalletAdjustmentUnit } from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, t } from '@sharghi/i18n';
import { Alert, Dialog } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction } from '../api.js';
import * as I from '../icons.js';
import { wasApplied } from '../two-person.js';
import { StatusDot } from './common.js';
import { quantity } from './reconcile.js';
import { decimalToUnits } from './settings.js';

/** Changing a customer's balance by hand (P6-65), and the list of the changes made. */

type Direction = 'CREDIT' | 'DEBIT';
const DIRECTIONS: readonly Direction[] = ['CREDIT', 'DEBIT'];

const freeBalance = (w: Wallet, unit: WalletAdjustmentUnit): bigint =>
  BigInt(unit === 'IRR' ? w.irr.available : unit === 'XAU750_MG' ? w.goldMg.available : w.coins.available);

/** What staff type (whole Toman, grams to the milligram, whole coins) in the ledger's units; null when it is not such an amount. */
export function adjustmentAmount(unit: WalletAdjustmentUnit, raw: string): string | null {
  const units = decimalToUnits(raw, unit === 'XAU750_MG' ? 3 : 0, unit === 'IRR' ? 12 : 9);
  if (units === null || BigInt(units) === 0n) return null;
  return unit === 'IRR' ? `${units}0` : units;
}

export function AdjustBalanceDialog({ customerId, name, wallet, onClose, onDone }: { customerId: string; name: string; wallet: Wallet; onClose: () => void; onDone: (message: string) => void }) {
  const action = useStaffAction(['staff-customer', customerId]);
  const [direction, setDirection] = useState<Direction>('CREDIT');
  const [unit, setUnit] = useState<WalletAdjustmentUnit>('IRR');
  const [raw, setRaw] = useState('');
  const [reason, setReason] = useState('');
  const amount = adjustmentAmount(unit, raw);
  const now = freeBalance(wallet, unit);
  const after = amount === null ? null : direction === 'CREDIT' ? now + BigInt(amount) : now - BigInt(amount);
  const tooMuch = after !== null && after < 0n;
  const ready = amount !== null && !tooMuch && reason.trim().length >= 3;

  async function submit() {
    if (!ready || amount === null) return;
    const res = await action.run(`/v1/staff/customers/${customerId}/wallet-adjustments`, { unit, direction, amount, reason: reason.trim() });
    if (res !== null) onDone(t(wasApplied(res) ? 'admin.cd.adj.done' : 'admin.cd.adj.sent'));
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(o) => (o ? undefined : onClose())}
      className="adm-dlg"
      title={`${t('admin.cd.correction')} · ${name}`}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className={`adm-btn ${direction === 'DEBIT' ? 'adm-btn--danger' : 'adm-btn--primary'}`} disabled={!ready || action.busy} onClick={() => void submit()}>
            {amount !== null && !tooMuch ? fillMessage(t(`admin.approvals.adjust.${direction}`), { amount: quantity(unit, amount) }) : t('admin.cd.adj.confirm')}
          </button>
        </>
      }
    >
      <div className="adm-dlg__body">
        <p className="adm-dlg__text">{t('admin.cd.adj.text')}</p>
        <div role="radiogroup" aria-label={t('admin.cd.adj.direction')} className="adm-chips">
          {DIRECTIONS.map((x) => (
            <label key={x} className="adm-chip">
              <input type="radio" name="adj-dir" checked={direction === x} onChange={() => setDirection(x)} />
              <span>{t(`admin.cd.adj.${x}`)}</span>
            </label>
          ))}
        </div>
        <div className="adm-field">
          <label htmlFor="adj-unit" className="adm-field__label">
            {t('admin.cd.adj.unit')}
          </label>
          <div className="adm-inp">
            <select
              id="adj-unit"
              value={unit}
              onChange={(e) => {
                setUnit(e.target.value as WalletAdjustmentUnit);
                setRaw('');
              }}
            >
              {WALLET_ADJUSTMENT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {t(`admin.cd.adj.unit.${u}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="adm-field">
          <label htmlFor="adj-amount" className="adm-field__label">
            {t('admin.cd.adj.amount')}
          </label>
          <div className="adm-inp" data-invalid={(raw !== '' && amount === null) || tooMuch ? 'true' : undefined}>
            <input id="adj-amount" dir="ltr" inputMode={unit === 'XAU750_MG' ? 'decimal' : 'numeric'} autoComplete="off" aria-describedby="adj-after" value={raw} onChange={(e) => setRaw(e.target.value)} />
          </div>
          <p id="adj-after" className="adm-field__hint" aria-live="polite">
            {fillMessage(t('admin.cd.adj.now'), { amount: quantity(unit, now.toString()) })}
            {after === null ? null : tooMuch ? ` · ${t('admin.cd.adj.tooMuch')}` : ` · ${fillMessage(t('admin.cd.adj.after'), { amount: quantity(unit, after.toString()) })}`}
          </p>
        </div>
        <div className="adm-field">
          <label htmlFor="adj-reason" className="adm-field__label">
            {t('admin.cd.adj.reason')}
          </label>
          <textarea id="adj-reason" className="adm-textarea" rows={2} maxLength={500} aria-describedby="adj-reason-hint" value={reason} onChange={(e) => setReason(e.target.value)} />
          <p id="adj-reason-hint" className="adm-field__hint">
            {t('admin.cd.adj.reasonHint')}
          </p>
        </div>
        <div className="adm-dlg__info">
          <I.InfoIcon />
          <span>{t(unit === 'IRR' ? 'admin.cd.adj.bankNote' : 'admin.cd.adj.metalNote')}</span>
        </div>
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

export function AdjustmentsTab({ rows }: { rows: readonly StaffWalletAdjustment[] }) {
  return (
    <div className="adm-hscroll">
      {rows.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.cd.adj.none')}</p>
      ) : (
        <table className="adm-tbl" aria-label={t('admin.cd.tab.adj')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.cd.adj.amount')}</th>
              <th scope="col">{t('admin.cd.adj.reason')}</th>
              <th scope="col">{t('admin.cd.adj.col.who')}</th>
              <th scope="col">{t('admin.cd.col.time')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <StatusDot tone={r.direction === 'CREDIT' ? 'success' : 'danger'}>{fillMessage(t(`admin.approvals.adjust.${r.direction}`), { amount: quantity(r.unit, r.amount) })}</StatusDot>
                </td>
                <td className="adm-tbl__wrap">{r.reason}</td>
                <td>{r.requestedByName === r.approvedByName ? r.requestedByName : fillMessage(t('admin.cd.adj.by'), { maker: r.requestedByName, checker: r.approvedByName })}</td>
                <td>{formatTehranJalali(new Date(r.createdAt))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
