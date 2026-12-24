import type { ApprovalType } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalState, JsonValue } from '../../../../db/types.js';

export interface ApprovalRecord {
  id: string;
  type: string;
  state: ApprovalState;
  payload: JsonValue;
  makerId: string;
  checkerId: string | null;
  outcome: string | null;
  createdAt: Date;
  decidedAt: Date | null;
}

export interface StaffActor {
  id: string;
  permissions: ReadonlySet<string>;
}

export interface ApprovalExecutionContext {
  requestId: string;
  type: string;
  payload: JsonValue;
  makerId: string;
  checkerId: string;
}

/** Executes the stored command inside the approving transaction. */
export interface ApprovalHandler {
  /** Returns an error message when the payload is malformed, otherwise undefined. */
  validatePayload(payload: unknown): string | undefined;
  /** Rules a payload can already break when it is asked for; throws an ApiException. `execute` checks them again. */
  checkSubmit?(trx: Db, payload: JsonValue): Promise<void>;
  /** Throw to abort (the approval stays PENDING and the transaction rolls back). Returns outcome text. */
  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string>;
}

/** Permission a maker needs to submit each command type (OPEN P1-5: confirm with owner). */
export const SUBMIT_PERMISSION: Readonly<Record<ApprovalType, string>> = {
  UPDATE_SPREAD_FEE: 'submit_price_fee_changes',
  SET_MANUAL_PRICE: 'submit_price_fee_changes',
  CREATE_STAFF: 'settings_staff',
  CHANGE_STAFF_ROLE: 'settings_staff',
  RESET_STAFF_2FA: 'settings_staff',
  UPDATE_SETTING_MONEY: 'settings_staff',
  REVERSE_JOURNAL: 'second_approval_money_price',
  DEPOSIT_SECOND_APPROVAL: 'approve_deposits',
  WITHDRAWAL_SECOND_APPROVAL: 'pay_withdrawals',
  // P4-8 / P4-9: the plan's `trade_with_counterparties` is the seeded `trade_counterparties`
  SUSPEND_COUNTERPARTY: 'trade_counterparties',
  UPDATE_COUNTERPARTY_CREDIT: 'trade_counterparties',
  HEDGE_DISCREPANCY_SETTLE: 'trade_counterparties',
  // P5-1: finance (or the general manager) requests; a different second approver decides.
  TREASURY_TRANSFER: 'second_approval_money_price',
  // P5-10: expenses and capital movements, always maker-checker.
  RECORD_EXPENSE: 'second_approval_money_price',
  CAPITAL_MOVEMENT: 'second_approval_money_price',
  // P5-7, P5-8, P5-22: finance (or the general manager) asks; a different second approver decides.
  CORRECTING_JOURNAL: 'second_approval_money_price',
  CARRY_FORWARD_CASE: 'second_approval_money_price',
  CLOSE_BUSINESS_DAY: 'second_approval_money_price',
  // P6-65: finance (or the general manager) asks; a different second approver decides.
  ADJUST_CUSTOMER_BALANCE: 'second_approval_money_price',
};

/** Permission a checker needs to approve or reject any request. */
export const CHECKER_PERMISSION = 'second_approval_money_price';
