import type { ExposureBreachReason } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';

/**
 * Company-side risk signals the trading layer needs (brief §6.1 dependency inversion).
 *
 * Trading (layer 4) may not import company modules (layer 5), yet auto-approval and the desk must
 * stop when the vault count disagrees (P4-4) or a hedging limit is breached (P4-7). Trading owns
 * this port; the company layer implements it (`CompanyRiskAdapter`) and binds it globally.
 * Every method reads inside the caller's transaction handle.
 */
export interface CompanyRiskPort {
  /** An OPEN `COUNT_DIFF` reconciliation item exists (P4-4): auto-approval is off. */
  hasOpenCountDiff(db: Db): Promise<boolean>;
  /** Exposure band / hedge-book limits (P4-7): any reason means breached. */
  exposureStatus(db: Db): Promise<{ breached: boolean; breachReasons: ExposureBreachReason[]; gold: GoldOpenPosition }>;
}

/** The company's open gold position (mg) against its hedging band; nulls when no target is set. */
export interface GoldOpenPosition {
  open: string | null;
  band: string | null;
  inBand: boolean | null;
}

export const COMPANY_RISK_PORT = Symbol('COMPANY_RISK_PORT');
