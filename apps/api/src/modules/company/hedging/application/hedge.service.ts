import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type HedgeAllocationInput,
  type HedgeCashSettle,
  type HedgeGoldDeliver,
  type HedgeGoldReceive,
  type HedgePurposeCode,
  type HedgeTradeCreate,
  type HedgeTradeView,
  type HedgingOverview,
} from '@sharghi/contracts';
import { asMilligram, asPpm, hedgeAmounts, weightToleranceMg } from '@sharghi/money';
import { sql, type Selectable } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { HedgeCashLegsTable, HedgeGoldLegsTable, HedgeTradesTable, InstrumentCode, JsonValue, MetalUnit } from '../../../../db/types.js';
import { concurrentModification, mapDomainErrors, okResult, refusal } from '../../../customer-access/common/results.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { CoverageBreachError, type JournalLine } from '../../../money-core/ledger/domain/ledger.domain.js';
import { lockCapacityGuard, sellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { activeOperatingAccount, bankReferenceTaken } from '../../../platform/bank-references/bank-references.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { CounterpartyService, type CounterpartyRow } from '../../counterparties/application/counterparty.service.js';
import { canTrade, parseTerms } from '../../counterparties/domain/counterparty.js';
import { allocatePieceCode, InventoryService, type HedgeIntakePiece } from '../../inventory/application/inventory.service.js';
import { SafeAccessService } from '../../inventory/application/safe-access.service.js';
import type { TreasuryStaff } from '../../inventory/application/staff-actor.js';
import { pieceEq750 } from '../../inventory/domain/piece.js';
import {
  cashLegLines,
  cashLegStateMachine,
  checkDelivery,
  goldLegLines,
  goldLegStateMachine,
  hedgeTradeStateMachine,
  openJournalLines,
  quoteUnitOf,
  tradeStateFromLegs,
  type AccountIdOf,
} from '../domain/hedge.js';
import { evaluateExposure } from '../../exposure/domain/exposure.js';
import { loadTradeViews } from './hedge-trade.view.js';

type TradeRow = Selectable<HedgeTradesTable>;
type CashLegRow = Selectable<HedgeCashLegsTable>;
type GoldLegRow = Selectable<HedgeGoldLegsTable>;

const UNIT_OF: Record<InstrumentCode, MetalUnit> = { GOLD_750: 'XAU750_MG', EMAMI_COIN: 'EMAMI_PC' };
const ALLOCATABLE_ORDER_STATES = ['PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'COMPLETED', 'MANUAL_REVIEW'] as const;

/** `hedging.policy` (seeded in 003). */
export interface HedgingPolicy {
  backToBackAboveMg: bigint;
  targetMg: bigint;
  bandMg: bigint;
  maxLongMg: bigint;
  maxShortMg: bigint;
  maxExposureToman: bigint;
  maxOpenHours: number;
}

function int(v: JsonValue | undefined, fallback: bigint): bigint {
  return typeof v === 'number' && Number.isSafeInteger(v) ? BigInt(v) : fallback;
}

export function parsePolicy(value: JsonValue | undefined): HedgingPolicy {
  const o = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    backToBackAboveMg: int(o['backToBackAboveMg'], 50_000n),
    targetMg: int(o['targetMg'], 0n),
    bandMg: int(o['bandMg'], 0n),
    maxLongMg: int(o['maxLongMg'], 0n),
    maxShortMg: int(o['maxShortMg'], 0n),
    maxExposureToman: int(o['maxExposureToman'], 0n),
    maxOpenHours: Number(int(o['maxOpenHours'], 0n)),
  };
}

/**
 * Hedge trades with a cash leg and a gold leg (Phase 4 slice 3) and their allocations to customer
 * orders (slice 4). Every money / metal movement is a journal in the caller's transaction.
 */
@Injectable()
export class HedgeService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(CounterpartyService) private readonly counterparties: CounterpartyService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(SafeAccessService) private readonly safe: SafeAccessService,
  ) {}

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  list(q: { state?: TradeRow['state'] | undefined; counterpartyId?: string | undefined; offset: number; limit: number }) {
    return loadTradeViews(this.db, { ...(q.state ? { state: q.state } : {}), ...(q.counterpartyId ? { counterpartyId: q.counterpartyId } : {}), offset: q.offset, limit: q.limit });
  }

  async view(db: Db, id: string): Promise<HedgeTradeView | null> {
    return (await loadTradeViews(db, { ids: [id], limit: 1 })).trades[0] ?? null;
  }

  get(id: string): Promise<HedgeTradeView | null> {
    return this.view(this.db, id);
  }

  async policy(db: Db = this.db): Promise<HedgingPolicy> {
    return parsePolicy((await this.settings.getEffective('hedging.policy', db))?.value);
  }

  /** Exposure read model + limit breach (P4-7): band and hedge-book limits. */
  async overview(db: Db = this.db): Promise<HedgingOverview> {
    const [policy, coinTarget, gold, coins, open, book] = await Promise.all([
      this.policy(db),
      this.settings.getEffective('treasury.coin_target', db),
      this.exposureUnit(db, 'GOLD_750'),
      this.exposureUnit(db, 'EMAMI_COIN'),
      db.selectFrom('hedge_trades').select(sql<number>`count(*)::int`.as('n')).where('state', 'in', ['OPEN', 'DISCREPANCY']).executeTakeFirstOrThrow(),
      this.openHedgeBook(db),
    ]);
    const ct = coinTarget?.value !== null && typeof coinTarget?.value === 'object' && !Array.isArray(coinTarget.value) ? coinTarget.value : {};
    const coinTargetMg = 'targetCoins' in ct ? int(ct['targetCoins'], 0n) : null;
    const coinBand = 'bandCoins' in ct ? int(ct['bandCoins'], 0n) : null;
    const evaled = evaluateExposure(
      { economicNet: BigInt(gold.economicNet), target: policy.targetMg, band: policy.bandMg },
      { economicNet: BigInt(coins.economicNet), target: coinTargetMg, band: coinBand },
      {
        openLong: book.openLongMg,
        openShort: book.openShortMg,
        openExposureToman: book.openExposureToman,
        maxOpenAgeHours: book.maxOpenAgeHours,
        maxLong: policy.maxLongMg,
        maxShort: policy.maxShortMg,
        maxExposureToman: policy.maxExposureToman,
        maxOpenHours: policy.maxOpenHours,
      },
    );
    const withTarget = (
      u: Omit<HedgingOverview['gold'], 'target' | 'band' | 'open' | 'inBand'>,
      target: bigint | null,
      band: bigint | null,
      inBandFlag: boolean | null,
    ): HedgingOverview['gold'] => {
      if (target === null || band === null) return { ...u, target: null, band: null, open: null, inBand: null };
      const openQty = BigInt(u.economicNet) - target;
      return { ...u, target: target.toString(), band: band.toString(), open: openQty.toString(), inBand: inBandFlag };
    };
    return {
      gold: withTarget(gold, policy.targetMg, policy.bandMg, evaled.goldInBand),
      coins: withTarget(coins, coinTargetMg, coinBand, evaled.coinsInBand),
      policy: {
        backToBackAboveMg: policy.backToBackAboveMg.toString(),
        targetMg: policy.targetMg.toString(),
        bandMg: policy.bandMg.toString(),
        maxLongMg: policy.maxLongMg.toString(),
        maxShortMg: policy.maxShortMg.toString(),
        maxExposureToman: policy.maxExposureToman.toString(),
        maxOpenHours: policy.maxOpenHours,
      },
      openTrades: open.n,
      book: {
        openLongMg: book.openLongMg.toString(),
        openShortMg: book.openShortMg.toString(),
        openExposureToman: book.openExposureToman.toString(),
        oldestOpenAt: book.oldestOpenAt ? book.oldestOpenAt.toISOString() : null,
      },
      breached: evaled.breached,
      breachReasons: evaled.reasons,
      now: new Date().toISOString(),
    };
  }

  /** Fast gate for OMS auto-approval (P4-7). */
  async isBreached(db: Db = this.db): Promise<boolean> {
    return (await this.overview(db)).breached;
  }

  /** Open hedge book for limit checks: long/short metal (gold mg) and notional Toman + oldest age. */
  private async openHedgeBook(db: Db): Promise<{ openLongMg: bigint; openShortMg: bigint; openExposureToman: bigint; maxOpenAgeHours: number; oldestOpenAt: Date | null }> {
    const rows = await db
      .selectFrom('hedge_trades')
      .select(['side', 'quantity', 'total_irr', 'unit', 'created_at'])
      .where('state', 'in', ['OPEN', 'DISCREPANCY'])
      .execute();
    let openLongMg = 0n;
    let openShortMg = 0n;
    let openExposureToman = 0n;
    let maxAgeMs = 0;
    let oldestOpenAt: Date | null = null;
    const now = Date.now();
    for (const r of rows) {
      if (r.unit === 'XAU750_MG') {
        if (r.side === 'BUY') openLongMg += r.quantity;
        else openShortMg += r.quantity;
      }
      openExposureToman += r.total_irr / 10n;
      maxAgeMs = Math.max(maxAgeMs, now - r.created_at.getTime());
      if (!oldestOpenAt || r.created_at < oldestOpenAt) oldestOpenAt = r.created_at;
    }
    return { openLongMg, openShortMg, openExposureToman, maxOpenAgeHours: Math.ceil(maxAgeMs / 3_600_000), oldestOpenAt };
  }

  private async exposureUnit(db: Db, instrument: InstrumentCode) {
    const unit = UNIT_OF[instrument];
    const [cap, receivable, payable] = await Promise.all([
      sellCapacity(db, instrument),
      this.ledger.getBalance(await this.ledger.getCompanyAccountId('counterparty_gold_receivable', unit, db), db),
      this.ledger.getBalance(await this.ledger.getCompanyAccountId('counterparty_gold_payable', unit, db), db),
    ]);
    const hardNet = cap.vault - payable - cap.customerLiabilities;
    return {
      vault: cap.vault.toString(),
      receivable: receivable.toString(),
      payable: payable.toString(),
      customerLiabilities: cap.customerLiabilities.toString(),
      hardNet: hardNet.toString(),
      economicNet: (hardNet + receivable).toString(),
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  private async accounts(trx: Db, needed: ReadonlyArray<readonly [string, 'IRR' | MetalUnit]>): Promise<AccountIdOf> {
    const ids = new Map<string, string>();
    for (const [kind, unit] of needed) ids.set(`${kind}:${unit}`, await this.ledger.getCompanyAccountId(kind, unit, trx));
    return (kind, unit) => {
      const id = ids.get(`${kind}:${unit}`);
      if (!id) throw new Error(`account ${kind}:${unit} not resolved`);
      return id;
    };
  }

  private allAccounts(trx: Db, unit: MetalUnit): Promise<AccountIdOf> {
    return this.accounts(trx, [
      ['counterparty_gold_receivable', unit],
      ['counterparty_gold_payable', unit],
      ['counterparty_cash_receivable', 'IRR'],
      ['counterparty_cash_payable', 'IRR'],
      ['trading_position_irr', 'IRR'],
      [unit === 'XAU750_MG' ? 'trading_position_xau' : 'trading_position_emami', unit],
      [unit === 'XAU750_MG' ? 'vault_gold' : 'vault_coin', unit],
      ['operating_bank', 'IRR'],
    ]);
  }

  private async post(trx: Db, type: string, tradeId: string, staff: TreasuryStaff, lines: JournalLine[], enforceCoverage = false): Promise<string> {
    const posted = await this.ledger.postJournal(
      { idempotencyKey: uuidv7(), type, causation: { type: 'hedge_trade', id: tradeId }, actor: { type: 'staff', id: staff.id }, lines, ...(enforceCoverage ? { enforceCoverage: true } : {}) },
      trx,
    );
    return posted.journalId;
  }

  private lockTrade(trx: Db, id: string): Promise<TradeRow | undefined> {
    return trx.selectFrom('hedge_trades').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private lockCash(trx: Db, tradeId: string): Promise<CashLegRow> {
    return trx.selectFrom('hedge_cash_legs').selectAll().where('hedge_trade_id', '=', tradeId).forUpdate().executeTakeFirstOrThrow();
  }

  private lockGold(trx: Db, tradeId: string): Promise<GoldLegRow> {
    return trx.selectFrom('hedge_gold_legs').selectAll().where('hedge_trade_id', '=', tradeId).forUpdate().executeTakeFirstOrThrow();
  }

  private async auditTrade(trx: Db, staff: TreasuryStaff, action: string, tradeId: string, after: Record<string, JsonValue>, meta: RequestMeta, before?: Record<string, JsonValue>): Promise<void> {
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action, entityType: 'hedge_trade', entityId: tradeId, ...(before ? { before } : {}), after, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
  }

  /** Moves the trade to the state its legs imply; leaving OPEN releases the counterparty credit. */
  private async syncTradeState(trx: Db, trade: TradeRow, staff: TreasuryStaff, meta: RequestMeta): Promise<void> {
    const [cash, gold] = await Promise.all([this.lockCash(trx, trade.id), this.lockGold(trx, trade.id)]);
    const target = tradeStateFromLegs(cash.state, gold.state);
    if (target === trade.state) return;
    const event = target === 'SETTLED' ? 'settle' : target === 'DISCREPANCY' ? 'discrepancy' : 'cancel';
    const to = hedgeTradeStateMachine.next(trade.state, event);
    const updated = await trx
      .updateTable('hedge_trades')
      .set({ state: to, ...(to === 'SETTLED' ? { settled_at: sql<Date>`now()` } : {}), version: trade.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', trade.id)
      .where('version', '=', trade.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    if (trade.state === 'OPEN') {
      const cp = await this.counterparties.lock(trx, trade.counterparty_id);
      if (cp) await this.counterparties.adjustCreditUsed(trx, cp, -trade.total_irr);
    }
    await this.counterparties.refreshScore(trx, trade.counterparty_id);
    await this.auditTrade(trx, staff, `hedge.${to.toLowerCase()}`, trade.id, { state: to }, meta, { state: trade.state });
  }

  // -------------------------------------------------------------------------
  // Create
  // -------------------------------------------------------------------------
  async create(trx: Db, staff: TreasuryStaff, input: HedgeTradeCreate, meta: RequestMeta, proposalDecisionId: string | null = null): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const unit = UNIT_OF[input.instrument];
      const quantity = BigInt(input.quantity);
      const price = BigInt(input.priceToman);
      const cp = await this.counterparties.lock(trx, input.counterpartyId);
      if (!cp) return refusal(404, ErrorCode.NOT_FOUND, 'Counterparty not found');
      if (!canTrade(cp.status)) return refusal(409, ErrorCode.COUNTERPARTY_UNAVAILABLE, `Counterparty is ${cp.status}`);
      if (cp.unit !== unit) return refusal(422, ErrorCode.VALIDATION, `Counterparty trades ${cp.unit}, not ${input.instrument}`);
      if (quantity < cp.min_lot || quantity > cp.max_lot) {
        return refusal(422, ErrorCode.LOT_OUT_OF_RANGE, `Quantity must be between ${cp.min_lot.toString()} and ${cp.max_lot.toString()}`);
      }
      const terms = parseTerms(cp.settlement_terms_json);
      const amounts = hedgeAmounts(input.side, quantity, price, asPpm(BigInt(terms.feePpm)), quoteUnitOf(unit));
      const headroom = cp.credit_limit_irr - cp.credit_used_irr;
      if (amounts.totalIrr > headroom) {
        return refusal(422, ErrorCode.CREDIT_LIMIT_EXCEEDED, `Trade value ${amounts.totalIrr.toString()} IRR exceeds the counterparty's credit headroom ${(headroom > 0n ? headroom : 0n).toString()} IRR`);
      }

      const id = uuidv7();
      const code = await allocatePieceCode(trx, 'HEDGE_IN_TRANSIT');
      const acc = await this.allAccounts(trx, unit);
      const openJournalId = await this.post(trx, 'HEDGE_TRADE_OPEN', id, staff, openJournalLines(input.side, unit, quantity, amounts.totalIrr, acc));
      await trx
        .insertInto('hedge_trades')
        .values({
          id,
          human_code: code,
          counterparty_id: cp.id,
          side: input.side,
          instrument_code: input.instrument,
          unit,
          quantity,
          price_toman: price,
          fee_ppm: BigInt(terms.feePpm),
          notional_irr: amounts.grossIrr,
          fee_irr: amounts.feeIrr,
          total_irr: amounts.totalIrr,
          // P5-11: the mid the trade is measured against (counterparty price improvement)
          reference_mid_toman: sql<bigint | null>`(SELECT mid_toman FROM published_prices WHERE instrument_code = ${input.instrument} ORDER BY published_at DESC LIMIT 1)`,
          purpose_code: input.purposeCode ?? null,
          settlement_due_at: sql<Date>`now() + make_interval(days => ${terms.settlementDays})`,
          note: input.note ?? null,
          open_journal_id: openJournalId,
          created_by: staff.id,
          proposal_decision_id: proposalDecisionId,
        })
        .execute();
      await trx.insertInto('hedge_cash_legs').values({ hedge_trade_id: id, direction: input.side === 'BUY' ? 'PAY' : 'RECEIVE', amount_irr: amounts.totalIrr }).execute();
      await trx.insertInto('hedge_gold_legs').values({ hedge_trade_id: id, direction: input.side === 'BUY' ? 'RECEIVE' : 'DELIVER', unit, expected_qty: quantity }).execute();
      await this.counterparties.adjustCreditUsed(trx, cp, amounts.totalIrr);
      await this.auditTrade(
        trx,
        staff,
        'hedge.created',
        id,
        { code, counterpartyId: cp.id, side: input.side, instrument: input.instrument, quantity: input.quantity, priceToman: input.priceToman, totalIrr: amounts.totalIrr.toString(), purposeCode: input.purposeCode ?? null, journalId: openJournalId },
        meta,
      );
      if (input.allocations && input.allocations.length > 0) {
        const trade = (await this.lockTrade(trx, id))!;
        const refused = await this.insertAllocations(trx, staff, trade, input.allocations, meta);
        if (refused) throw new ApiException(refused.status, refused.code, refused.message);
      }
      return okResult(201, { trade: await this.view(trx, id) });
    });
  }

  // -------------------------------------------------------------------------
  // Cash leg
  // -------------------------------------------------------------------------
  async settleCash(trx: Db, staff: TreasuryStaff, tradeId: string, action: 'pay' | 'receive', body: HedgeCashSettle, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const trade = await this.lockTrade(trx, tradeId);
      if (!trade) return refusal(404, ErrorCode.NOT_FOUND, 'Hedge trade not found');
      if (trade.state !== 'OPEN') return refusal(409, ErrorCode.ILLEGAL_STATE, `Trade is ${trade.state}`);
      const leg = await this.lockCash(trx, tradeId);
      if ((action === 'pay') !== (leg.direction === 'PAY')) return refusal(409, ErrorCode.ILLEGAL_STATE, `This trade's cash leg is ${leg.direction}`);
      if (!cashLegStateMachine.can(leg.state, action)) return refusal(409, ErrorCode.ILLEGAL_STATE, `Cash leg is ${leg.state}`);
      const to = cashLegStateMachine.next(leg.state, action);
      // P5-19/P5-20: the real payment's tracking number lets the statement line be matched; it is
      // registered by the database and unique per bank across every company movement.
      let bank: { operating_account_id: string; bank_code: string; tracking_number: string } | null = null;
      if (body.trackingNumber !== undefined) {
        const account = await activeOperatingAccount(trx, body.operatingAccountId);
        if (!account) return refusal(422, ErrorCode.VALIDATION, 'No active operating bank account with that id');
        if (await bankReferenceTaken(trx, account.bank_code, body.trackingNumber)) {
          return refusal(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This tracking number is already recorded for this bank');
        }
        bank = { operating_account_id: account.id, bank_code: account.bank_code, tracking_number: body.trackingNumber };
      }
      const acc = await this.allAccounts(trx, trade.unit);
      const journalId = await this.post(trx, action === 'pay' ? 'HEDGE_CASH_PAY' : 'HEDGE_CASH_RECEIVE', trade.id, staff, cashLegLines(trade.side, leg.amount_irr, acc));
      const updated = await trx
        .updateTable('hedge_cash_legs')
        .set({ state: to, bank_reference: body.bankReference ?? null, ...bank, journal_id: journalId, settled_by: staff.id, settled_at: sql<Date>`now()`, version: leg.version + 1, updated_at: sql<Date>`now()` })
        .where('id', '=', leg.id)
        .where('version', '=', leg.version)
        .executeTakeFirst();
      if (updated.numUpdatedRows !== 1n) throw concurrentModification();
      await this.auditTrade(trx, staff, `hedge.cash_${action}`, trade.id, { cashLeg: to, amountIrr: leg.amount_irr.toString(), journalId }, meta, { cashLeg: leg.state });
      await this.syncTradeState(trx, trade, staff, meta);
      return okResult(200, { trade: await this.view(trx, trade.id) });
    });
  }

  // -------------------------------------------------------------------------
  // Gold leg
  // -------------------------------------------------------------------------
  private async finishGoldLeg(
    trx: Db,
    staff: TreasuryStaff,
    trade: TradeRow,
    leg: GoldLegRow,
    cp: CounterpartyRow,
    actual: bigint,
    journalId: string,
    pieceIds: string[],
    safeSessionId: string,
    meta: RequestMeta,
  ): Promise<void> {
    const tolerance = trade.unit === 'XAU750_MG' ? weightToleranceMg(asMilligram(trade.quantity), cp.weight_tolerance_mg_per_100g) : 0n;
    const check = checkDelivery(leg.expected_qty, actual, tolerance);
    const to = goldLegStateMachine.next(leg.state, check.withinTolerance ? 'deliver' : 'discrepancy');
    const updated = await trx
      .updateTable('hedge_gold_legs')
      .set({
        state: to,
        actual_qty: actual,
        discrepancy_qty: check.discrepancy,
        tolerance_qty: tolerance,
        piece_ids: JSON.stringify(pieceIds),
        safe_session_id: safeSessionId,
        journal_id: journalId,
        delivered_by: staff.id,
        delivered_at: sql<Date>`now()`,
        version: leg.version + 1,
        updated_at: sql<Date>`now()`,
      })
      .where('id', '=', leg.id)
      .where('version', '=', leg.version)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    if (!check.withinTolerance) {
      // P4-9: settled in Rial by a correcting journal with second approval (slice 6)
      await trx
        .insertInto('reconciliation_items')
        .values({ kind: 'ASSAY_DIFF', state: 'OPEN', ref_type: 'hedge_gold_leg', ref_id: leg.id, unit: trade.unit, amount: check.discrepancy, note: `${trade.human_code}: tolerance ${tolerance.toString()}` })
        .execute();
    }
    await this.auditTrade(
      trx,
      staff,
      trade.side === 'BUY' ? 'hedge.gold_received' : 'hedge.gold_delivered',
      trade.id,
      { goldLeg: to, expected: leg.expected_qty.toString(), actual: actual.toString(), discrepancy: check.discrepancy.toString(), tolerance: tolerance.toString(), journalId },
      meta,
      { goldLeg: leg.state },
    );
    await this.syncTradeState(trx, trade, staff, meta);
  }

  private async lockForGold(trx: Db, tradeId: string, direction: 'RECEIVE' | 'DELIVER') {
    const trade = await this.lockTrade(trx, tradeId);
    if (!trade) return { refused: refusal(404, ErrorCode.NOT_FOUND, 'Hedge trade not found') } as const;
    if (trade.state !== 'OPEN') return { refused: refusal(409, ErrorCode.ILLEGAL_STATE, `Trade is ${trade.state}`) } as const;
    const leg = await this.lockGold(trx, tradeId);
    if (leg.direction !== direction) return { refused: refusal(409, ErrorCode.ILLEGAL_STATE, `This trade's gold leg is ${leg.direction}`) } as const;
    if (leg.state !== 'PENDING_DELIVERY') return { refused: refusal(409, ErrorCode.ILLEGAL_STATE, `Gold leg is ${leg.state}`) } as const;
    const cp = (await trx.selectFrom('counterparties').selectAll().where('id', '=', trade.counterparty_id).executeTakeFirst())!;
    return { trade, leg, cp } as const;
  }

  /** Company BUY: weighed / assayed pieces arrive in an OPEN INTAKE session and become FREE stock. */
  async receiveGold(trx: Db, staff: TreasuryStaff, tradeId: string, input: HedgeGoldReceive, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const locked = await this.lockForGold(trx, tradeId, 'RECEIVE');
      if ('refused' in locked) return locked.refused;
      const { trade, leg, cp } = locked;
      const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'INTAKE', staff.id);
      if (refused) return refused;
      const pieces: HedgeIntakePiece[] = [];
      for (const p of input.pieces) {
        const coin = p.kind === 'COIN_BATCH';
        if (coin !== (trade.unit === 'EMAMI_PC')) return refusal(422, ErrorCode.VALIDATION, `A ${trade.instrument_code} trade receives ${trade.unit === 'EMAMI_PC' ? 'coin batches' : 'gold pieces'}`);
        const weight = p.scaleWeightMg ? BigInt(p.scaleWeightMg) : null;
        const purity = p.purityPpt ? BigInt(p.purityPpt) : null;
        const eq750 = !coin && weight !== null && purity !== null ? pieceEq750(weight, purity) : null;
        if (!coin && (eq750 === null || eq750 <= 0n)) return refusal(422, ErrorCode.VALIDATION, 'Piece is too light to carry any 750-equivalent gold');
        pieces.push({
          kind: p.kind,
          scaleWeightMg: weight,
          purityPpt: purity,
          eq750Mg: eq750,
          coinCount: coin ? BigInt(p.coinCount!) : null,
          assayCode: p.assayCode ?? null,
          lab: p.lab ?? null,
          sealNumber: p.sealNumber ?? null,
          location: p.location,
        });
      }
      const actual = pieces.reduce((s, p) => s + (p.eq750Mg ?? p.coinCount ?? 0n), 0n);
      await lockCapacityGuard(trx, trade.instrument_code);
      const acc = await this.allAccounts(trx, trade.unit);
      const journalId = await this.post(trx, 'HEDGE_GOLD_RECEIVE', trade.id, staff, goldLegLines('BUY', trade.unit, leg.expected_qty, actual, acc));
      const rows = await this.inventory.intakeFromHedge(trx, staff, { legId: leg.id, journalId, safeSessionId: input.safeSessionId, pieces }, meta);
      await this.finishGoldLeg(trx, staff, trade, leg, cp, actual, journalId, rows.map((r) => r.id), input.safeSessionId, meta);
      return okResult(200, { trade: await this.view(trx, trade.id) });
    });
  }

  /** Company SELL: FREE backing pieces leave the safe in an OPEN OUTBOUND session. */
  async deliverGold(trx: Db, staff: TreasuryStaff, tradeId: string, input: HedgeGoldDeliver, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const locked = await this.lockForGold(trx, tradeId, 'DELIVER');
      if ('refused' in locked) return locked.refused;
      const { trade, leg, cp } = locked;
      const refused = await this.safe.requireOpen(trx, input.safeSessionId, 'OUTBOUND', staff.id);
      if (refused) return refused;
      const ids = [...new Set(input.pieceIds)];
      await lockCapacityGuard(trx, trade.instrument_code);
      const pieces = await this.inventory.lockPieces(trx, ids);
      if (pieces.length !== ids.length) return refusal(404, ErrorCode.NOT_FOUND, 'Piece not found');
      for (const p of pieces) {
        if (p.status !== 'FREE') return refusal(409, ErrorCode.ILLEGAL_STATE, `Piece ${p.code} is ${p.status}`);
        if ((p.kind === 'COIN_BATCH') !== (trade.unit === 'EMAMI_PC')) return refusal(422, ErrorCode.VALIDATION, `Piece ${p.code} is not ${trade.instrument_code}`);
      }
      const actual = pieces.reduce((s, p) => s + (p.eq750_mg ?? p.coin_count ?? 0n), 0n);
      const acc = await this.allAccounts(trx, trade.unit);
      let journalId: string;
      try {
        journalId = await this.post(trx, 'HEDGE_GOLD_DELIVER', trade.id, staff, goldLegLines('SELL', trade.unit, leg.expected_qty, actual, acc), true);
      } catch (err) {
        if (err instanceof CoverageBreachError) throw new ApiException(409, ErrorCode.INSUFFICIENT_CAPACITY, 'Delivering these pieces would leave customer holdings uncovered');
        throw err;
      }
      await this.inventory.deliverToHedge(trx, staff, pieces, { legId: leg.id, journalId, safeSessionId: input.safeSessionId }, meta);
      await this.finishGoldLeg(trx, staff, trade, leg, cp, actual, journalId, pieces.map((p) => p.id), input.safeSessionId, meta);
      return okResult(200, { trade: await this.view(trx, trade.id) });
    });
  }

  /**
   * P4-9 / slice 6: settle an assay/weight discrepancy in Rial (called from the
   * HEDGE_DISCREPANCY_SETTLE approval handler inside the approving transaction).
   */
  async settleDiscrepancy(
    trx: Db,
    staff: TreasuryStaff,
    tradeId: string,
    meta: RequestMeta,
    opts?: { approvalRequestId?: string },
  ): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const trade = await this.lockTrade(trx, tradeId);
      if (!trade) return refusal(404, ErrorCode.NOT_FOUND, 'Hedge trade not found');
      if (trade.state !== 'DISCREPANCY') return refusal(409, ErrorCode.ILLEGAL_STATE, `Trade is ${trade.state}`);
      const leg = await this.lockGold(trx, tradeId);
      if (leg.state !== 'DISCREPANCY' || leg.discrepancy_qty === null) {
        return refusal(409, ErrorCode.ILLEGAL_STATE, `Gold leg is ${leg.state}`);
      }
      const absDiff = leg.discrepancy_qty < 0n ? -leg.discrepancy_qty : leg.discrepancy_qty;
      if (absDiff === 0n) return refusal(422, ErrorCode.VALIDATION, 'No discrepancy to settle');
      // Value the missing/extra metal at the trade's locked Toman price → Rial.
      const settleIrr =
        trade.unit === 'XAU750_MG' ? (absDiff * trade.price_toman * 10n) / 1000n : absDiff * trade.price_toman * 10n;
      if (settleIrr <= 0n) return refusal(422, ErrorCode.VALIDATION, 'Settlement amount rounds to zero');
      const acc = await this.allAccounts(trx, trade.unit);
      const resultAcc = await this.ledger.getCompanyAccountId('trading_result', 'IRR', trx);
      // Short delivery on BUY (or over-delivery on SELL): we are owed cash. Opposite: we owe cash.
      const companyIsOwed = (trade.side === 'BUY' && leg.discrepancy_qty < 0n) || (trade.side === 'SELL' && leg.discrepancy_qty > 0n);
      const lines: JournalLine[] = companyIsOwed
        ? [
            { accountId: acc('counterparty_cash_receivable', 'IRR'), unit: 'IRR', side: 'debit', amount: settleIrr },
            { accountId: resultAcc, unit: 'IRR', side: 'credit', amount: settleIrr },
          ]
        : [
            { accountId: resultAcc, unit: 'IRR', side: 'debit', amount: settleIrr },
            { accountId: acc('counterparty_cash_payable', 'IRR'), unit: 'IRR', side: 'credit', amount: settleIrr },
          ];
      const journalId = await this.post(trx, 'HEDGE_DISCREPANCY_SETTLE', trade.id, staff, lines);
      const to = goldLegStateMachine.next(leg.state, 'settle_discrepancy');
      const updated = await trx
        .updateTable('hedge_gold_legs')
        .set({ state: to, version: leg.version + 1, updated_at: sql<Date>`now()` })
        .where('id', '=', leg.id)
        .where('version', '=', leg.version)
        .executeTakeFirst();
      if (updated.numUpdatedRows !== 1n) throw concurrentModification();
      const resolveNote = opts?.approvalRequestId
        ? `journal ${journalId}; approval ${opts.approvalRequestId}`
        : `journal ${journalId}`;
      await trx
        .updateTable('reconciliation_items')
        .set({
          state: 'RESOLVED',
          resolved_at: sql<Date>`now()`,
          resolved_by: staff.id,
          note: resolveNote,
          version: sql`version + 1`,
          updated_at: sql<Date>`now()`,
        })
        .where('kind', '=', 'ASSAY_DIFF')
        .where('ref_type', '=', 'hedge_gold_leg')
        .where('ref_id', '=', leg.id)
        .where('state', '=', 'OPEN')
        .execute();
      await this.auditTrade(
        trx,
        staff,
        'hedge.discrepancy_settled',
        trade.id,
        { goldLeg: to, settleIrr: settleIrr.toString(), journalId, approvalRequestId: opts?.approvalRequestId ?? null },
        meta,
        { goldLeg: leg.state },
      );
      await this.syncTradeState(trx, trade, staff, meta);
      return okResult(200, { trade: await this.view(trx, trade.id) });
    });
  }

  // -------------------------------------------------------------------------
  // Cancel (before either leg moved money or metal; a second person, not the creator, while the two-person rule is on)
  // -------------------------------------------------------------------------
  async cancel(trx: Db, staff: TreasuryStaff, tradeId: string, reason: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const trade = await this.lockTrade(trx, tradeId);
      if (!trade) return refusal(404, ErrorCode.NOT_FOUND, 'Hedge trade not found');
      if (trade.created_by === staff.id && (await twoPersonRequired(trx))) return refusal(403, ErrorCode.MAKER_CHECKER_VIOLATION, 'The trade is cancelled by someone other than its creator');
      if (!hedgeTradeStateMachine.can(trade.state, 'cancel')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Trade is ${trade.state}`);
      const [cash, gold] = await Promise.all([this.lockCash(trx, tradeId), this.lockGold(trx, tradeId)]);
      if (cash.state !== 'PENDING' || gold.state !== 'PENDING_DELIVERY') return refusal(409, ErrorCode.ILLEGAL_STATE, 'A leg has already moved money or metal');
      const reversal = await this.ledger.reverseJournal(
        { idempotencyKey: uuidv7(), journalId: trade.open_journal_id, actor: { type: 'staff', id: staff.id }, causation: { type: 'hedge_trade', id: trade.id } },
        trx,
      );
      await trx.updateTable('hedge_cash_legs').set({ state: 'CANCELLED', version: cash.version + 1, updated_at: sql<Date>`now()` }).where('id', '=', cash.id).execute();
      await trx.updateTable('hedge_gold_legs').set({ state: 'CANCELLED', version: gold.version + 1, updated_at: sql<Date>`now()` }).where('id', '=', gold.id).execute();
      await trx
        .updateTable('hedge_allocations')
        .set({ released_by: staff.id, released_at: sql<Date>`now()`, release_reason: reason })
        .where('hedge_trade_id', '=', trade.id)
        .where('released_at', 'is', null)
        .execute();
      const updated = await trx
        .updateTable('hedge_trades')
        .set({ state: 'CANCELLED', cancel_journal_id: reversal.journalId, cancelled_by: staff.id, cancelled_at: sql<Date>`now()`, version: trade.version + 1, updated_at: sql<Date>`now()` })
        .where('id', '=', trade.id)
        .where('version', '=', trade.version)
        .executeTakeFirst();
      if (updated.numUpdatedRows !== 1n) throw concurrentModification();
      const cp = await this.counterparties.lock(trx, trade.counterparty_id);
      if (cp) await this.counterparties.adjustCreditUsed(trx, cp, -trade.total_irr);
      await this.counterparties.refreshScore(trx, trade.counterparty_id);
      await this.auditTrade(trx, staff, 'hedge.cancelled', trade.id, { state: 'CANCELLED', reason, journalId: reversal.journalId, creatorId: trade.created_by }, meta, { state: trade.state });
      return okResult(200, { trade: await this.view(trx, trade.id) });
    });
  }

  // -------------------------------------------------------------------------
  // Allocations (slice 4, M:N)
  // -------------------------------------------------------------------------
  private async insertAllocations(
    trx: Db,
    staff: TreasuryStaff,
    trade: TradeRow,
    allocations: readonly HedgeAllocationInput[],
    meta: RequestMeta,
  ): Promise<{ status: number; code: ErrorCode; message: string } | null> {
    if (trade.state === 'CANCELLED') return { status: 409, code: ErrorCode.ILLEGAL_STATE, message: 'Trade is CANCELLED' };
    const orderIds = [...new Set(allocations.map((a) => a.orderId))];
    if (orderIds.length !== allocations.length) return { status: 422, code: ErrorCode.VALIDATION, message: 'An order appears twice' };
    const orders = await trx.selectFrom('orders').select(['id', 'human_code', 'instrument_code', 'side', 'state', 'quantity']).where('id', 'in', orderIds).orderBy('id').forUpdate().execute();
    const sumLive = async (column: 'hedge_trade_id' | 'order_id', id: string): Promise<bigint> => {
      const r = await trx.selectFrom('hedge_allocations').select(sql<string>`COALESCE(SUM(quantity), 0)::text`.as('q')).where(column, '=', id).where('released_at', 'is', null).executeTakeFirstOrThrow();
      return BigInt(r.q);
    };
    let tradeAllocated = await sumLive('hedge_trade_id', trade.id);
    for (const a of allocations) {
      const order = orders.find((o) => o.id === a.orderId);
      if (!order) return { status: 404, code: ErrorCode.NOT_FOUND, message: `Order ${a.orderId} not found` };
      if (order.instrument_code !== trade.instrument_code) return { status: 422, code: ErrorCode.VALIDATION, message: `Order ${order.human_code} is ${order.instrument_code}` };
      if (order.side !== trade.side) return { status: 422, code: ErrorCode.VALIDATION, message: `A company ${trade.side} hedges customer ${trade.side} orders` };
      if (!(ALLOCATABLE_ORDER_STATES as readonly string[]).includes(order.state)) return { status: 409, code: ErrorCode.ILLEGAL_STATE, message: `Order ${order.human_code} is ${order.state}` };
      const qty = BigInt(a.quantity);
      const live = await trx.selectFrom('hedge_allocations').select('id').where('hedge_trade_id', '=', trade.id).where('order_id', '=', order.id).where('released_at', 'is', null).executeTakeFirst();
      if (live) return { status: 409, code: ErrorCode.CONFLICT, message: `Order ${order.human_code} is already allocated to this trade` };
      if (tradeAllocated + qty > trade.quantity) return { status: 422, code: ErrorCode.ALLOCATION_EXCEEDED, message: 'Allocations exceed the trade quantity' };
      if ((await sumLive('order_id', order.id)) + qty > order.quantity) return { status: 422, code: ErrorCode.ALLOCATION_EXCEEDED, message: `Allocations exceed order ${order.human_code}` };
      await trx.insertInto('hedge_allocations').values({ hedge_trade_id: trade.id, order_id: order.id, quantity: qty, created_by: staff.id }).execute();
      tradeAllocated += qty;
      await this.auditTrade(trx, staff, 'hedge.allocated', trade.id, { orderId: order.id, orderCode: order.human_code, quantity: a.quantity }, meta);
    }
    return null;
  }

  async allocate(trx: Db, staff: TreasuryStaff, tradeId: string, allocations: readonly HedgeAllocationInput[], meta: RequestMeta): Promise<HandlerResult> {
    const trade = await this.lockTrade(trx, tradeId);
    if (!trade) return refusal(404, ErrorCode.NOT_FOUND, 'Hedge trade not found');
    const refused = await this.insertAllocations(trx, staff, trade, allocations, meta);
    // a refusal after some rows were written must roll back
    if (refused) throw new ApiException(refused.status, refused.code, refused.message);
    return okResult(200, { trade: await this.view(trx, trade.id) });
  }

  async unallocate(trx: Db, staff: TreasuryStaff, tradeId: string, allocationId: string, body: { reason: string; purposeCode?: HedgePurposeCode | undefined }, meta: RequestMeta): Promise<HandlerResult> {
    const trade = await this.lockTrade(trx, tradeId);
    if (!trade) return refusal(404, ErrorCode.NOT_FOUND, 'Hedge trade not found');
    const live = await trx.selectFrom('hedge_allocations').selectAll().where('hedge_trade_id', '=', tradeId).where('released_at', 'is', null).forUpdate().execute();
    const target = live.find((a) => a.id === allocationId);
    if (!target) return refusal(404, ErrorCode.NOT_FOUND, 'Allocation not found');
    const purpose = trade.purpose_code ?? body.purposeCode ?? null;
    if (live.length === 1 && purpose === null) return refusal(422, ErrorCode.PURPOSE_CODE_REQUIRED, 'Removing the last allocation needs a purpose code (P4-5)');
    if (trade.purpose_code === null && live.length === 1) {
      if (trade.state === 'SETTLED' || trade.state === 'CANCELLED') return refusal(409, ErrorCode.ILLEGAL_STATE, `Trade is ${trade.state}`);
      const updated = await trx
        .updateTable('hedge_trades')
        .set({ purpose_code: purpose, version: trade.version + 1, updated_at: sql<Date>`now()` })
        .where('id', '=', trade.id)
        .where('version', '=', trade.version)
        .executeTakeFirst();
      if (updated.numUpdatedRows !== 1n) throw concurrentModification();
    }
    await trx.updateTable('hedge_allocations').set({ released_by: staff.id, released_at: sql<Date>`now()`, release_reason: body.reason }).where('id', '=', target.id).execute();
    await this.auditTrade(trx, staff, 'hedge.unallocated', trade.id, { allocationId, orderId: target.order_id, quantity: target.quantity.toString(), reason: body.reason }, meta);
    return okResult(200, { trade: await this.view(trx, trade.id) });
  }
}
