import type { SafePurpose, SafeState } from '../../../../db/types.js';

/** P4-3: who may confirm someone else's safe session or count (the second named person). */
export const CONFIRMER_PERMISSIONS = ['open_safe', 'second_approval_money_price'] as const;

export function canConfirm(permissions: ReadonlySet<string>): boolean {
  return CONFIRMER_PERMISSIONS.some((p) => permissions.has(p));
}

export interface SafeSessionLike {
  state: SafeState;
  purpose: SafePurpose;
  opener_id: string;
  confirmer_id: string | null;
}

export type SafeSessionCheck = 'OK' | 'NOT_OPEN' | 'WRONG_PURPOSE' | 'NOT_PARTICIPANT';

/** A money / stock action inside the safe: the session is OPEN, for this purpose, and the actor is one of the two named people. */
export function checkSafeSession(s: SafeSessionLike, purpose: SafePurpose, actorId: string): SafeSessionCheck {
  if (s.state !== 'OPEN' || s.confirmer_id === null) return 'NOT_OPEN';
  if (s.purpose !== purpose) return 'WRONG_PURPOSE';
  if (actorId !== s.opener_id && actorId !== s.confirmer_id) return 'NOT_PARTICIPANT';
  return 'OK';
}
