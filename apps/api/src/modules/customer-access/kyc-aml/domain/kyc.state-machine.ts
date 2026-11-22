import type { KycLevel, KycRequestLevel, KycRequestState } from '../../../../db/types.js';
import { defineStateMachine } from '../../common/state-machine.js';

export type KycEvent = 'autoApprove' | 'escalate' | 'approve' | 'reject' | 'requestCorrection';

export const kycMachine = defineStateMachine<KycRequestState, KycEvent>('kyc_request', {
  SUBMITTED: { autoApprove: 'APPROVED', escalate: 'UNDER_REVIEW', reject: 'REJECTED' },
  UNDER_REVIEW: { approve: 'APPROVED', reject: 'REJECTED', requestCorrection: 'CORRECTION_REQUESTED' },
  APPROVED: {},
  REJECTED: {},
  CORRECTION_REQUESTED: {},
});

const ORDER: readonly KycLevel[] = ['L0', 'L1', 'L2', 'L3'];

export function levelRank(level: KycLevel): number {
  return ORDER.indexOf(level);
}

export function atLeast(level: KycLevel, required: KycLevel): boolean {
  return levelRank(level) >= levelRank(required);
}

/** Approving a request of `requestLevel` lifts the profile only from the level directly below. */
export function levelAfterApproval(current: KycLevel, requestLevel: KycRequestLevel): KycLevel {
  const target = requestLevel as KycLevel;
  return levelRank(target) === levelRank(current) + 1 ? target : current;
}

export type L1Outcome = 'match' | 'mismatch' | 'unknown';

/** L1 is automatic only when both the mobile ↔ national ID and civil-registry answers match. */
export function decideL1(mobileMatch: L1Outcome, registry: L1Outcome): 'autoApprove' | 'escalate' {
  return mobileMatch === 'match' && registry === 'match' ? 'autoApprove' : 'escalate';
}

export interface TierLimits {
  maxOrderMg: number | null;
  dailyBuyToman: number | null;
  dailyWithdrawalToman: number | null;
}

/**
 * Daily withdrawal cap in Toman for a level, from the `kyc.tier_limits` setting. `null` means the
 * level may not withdraw (safest reading of "none" in brief §17, OPEN_QUESTIONS P2-7).
 */
export function dailyWithdrawalCapToman(tiers: Record<string, TierLimits>, level: KycLevel): bigint | null {
  const tier = tiers[level];
  if (!tier || tier.dailyWithdrawalToman === null || !Number.isSafeInteger(tier.dailyWithdrawalToman)) {
    return null;
  }
  return BigInt(tier.dailyWithdrawalToman);
}
