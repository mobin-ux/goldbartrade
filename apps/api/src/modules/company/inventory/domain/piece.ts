import { asMilligram, to750EquivalentMg } from '@sharghi/money';
import type { PieceKind, PieceStatus } from '../../../../db/types.js';
import { defineStateMachine } from '../../../customer-access/common/state-machine.js';

export type PieceEvent = 'receive' | 'reserve' | 'unreserve' | 'deliver' | 'convert';

/**
 * Piece state machine (plan §2). Mirrored by the `inventory_pieces_guard` trigger.
 *   IN_TRANSIT → FREE (assay + dual-control intake)
 *   FREE ↔ RESERVED_DELIVERY → DELIVERED (Phase 6 delivery)
 *   FREE → CONVERTED (melt → bar, P4-11)
 */
export const pieceStateMachine = defineStateMachine<PieceStatus, PieceEvent>('inventory_piece', {
  IN_TRANSIT: { receive: 'FREE' },
  FREE: { reserve: 'RESERVED_DELIVERY', convert: 'CONVERTED' },
  RESERVED_DELIVERY: { unreserve: 'FREE', deliver: 'DELIVERED' },
  DELIVERED: {},
  CONVERTED: {},
});

/** P4-10 code prefixes. */
export const CODE_PREFIX: Readonly<Record<PieceKind, 'P' | 'B' | 'C' | 'H'>> = {
  MELTED: 'P',
  DELIVERY_BAR: 'B',
  COIN_BATCH: 'C',
  HEDGE_IN_TRANSIT: 'H',
};

export function pieceCode(kind: PieceKind, sequence: bigint): string {
  return `${CODE_PREFIX[kind]}-${sequence.toString().padStart(4, '0')}`;
}

/** P4-2: floor(scale weight × purity ‰ / 750), only through `@sharghi/money`. */
export function pieceEq750(scaleWeightMg: bigint, purityPpt: bigint): bigint {
  return to750EquivalentMg(asMilligram(scaleWeightMg), purityPpt);
}

export interface BackingPiece {
  kind: PieceKind;
  status: PieceStatus;
  eq750_mg: bigint | null;
  coin_count: bigint | null;
  purity_ppt: bigint | null;
  assay_code: string | null;
  seal_number: string | null;
}

const STOCK_STATUSES: readonly PieceStatus[] = ['FREE', 'RESERVED_DELIVERY'];

/**
 * Counts toward physical T (P4-1; same rule as the `inventory_backing_totals` view): in the
 * safe (FREE / RESERVED_DELIVERY) and assayed (gold) or sealed (coin batch).
 */
export function isBacking(p: BackingPiece): boolean {
  if (!STOCK_STATUSES.includes(p.status)) return false;
  if (p.kind === 'COIN_BATCH') return p.seal_number !== null && p.coin_count !== null;
  return p.purity_ppt !== null && p.assay_code !== null && p.eq750_mg !== null;
}

export interface BackingTotals {
  goldMg: bigint;
  coins: bigint;
  goldPieces: number;
  coinBatches: number;
}

export function backingTotals(pieces: readonly BackingPiece[]): BackingTotals {
  const totals: BackingTotals = { goldMg: 0n, coins: 0n, goldPieces: 0, coinBatches: 0 };
  for (const p of pieces) {
    if (!isBacking(p)) continue;
    if (p.kind === 'COIN_BATCH') {
      totals.coins += p.coin_count ?? 0n;
      totals.coinBatches += 1;
    } else {
      totals.goldMg += p.eq750_mg ?? 0n;
      totals.goldPieces += 1;
    }
  }
  return totals;
}

export interface CountDiff {
  goldDiffMg: bigint;
  coinDiff: bigint;
  balanced: boolean;
}

/** Count result vs system T: positive = more in the safe than the pieces say. */
export function countDiff(counted: { goldMg: bigint; coins: bigint }, system: { goldMg: bigint; coins: bigint }): CountDiff {
  const goldDiffMg = counted.goldMg - system.goldMg;
  const coinDiff = counted.coins - system.coins;
  return { goldDiffMg, coinDiff, balanced: goldDiffMg === 0n && coinDiff === 0n };
}

/** Ledger vault account and unit a piece kind posts to. */
export function vaultAccountOf(kind: PieceKind): { kind: 'vault_gold' | 'vault_coin'; unit: 'XAU750_MG' | 'EMAMI_PC' } {
  return kind === 'COIN_BATCH' ? { kind: 'vault_coin', unit: 'EMAMI_PC' } : { kind: 'vault_gold', unit: 'XAU750_MG' };
}
