import { Inject, Injectable, Logger } from '@nestjs/common';
import { asPpm, isPriceSpike } from '@sharghi/money';
import { sql } from 'kysely';
import { withTransaction, type Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode } from '../../../../db/types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { INSTRUMENTS, PricingService, type FeedObservation } from './pricing.service.js';

export type PollResult = 'PUBLISHED' | 'SPIKE_REJECTED' | 'FEED_UNAVAILABLE' | 'PUBLISH_REFUSED';

export interface PollOutcome {
  instrument: InstrumentCode;
  result: PollResult;
}

/**
 * Automatic price feed polling (step 2 slice 4, brief §8), run by the worker.
 *
 * Every `pricing.feed_poll_seconds` (0 = off, the shipped default, W-4) each instrument is fetched
 * from the feed adapter outside any transaction, then, under a per-instrument lock:
 *   - spike filter: a mid that moved more than `pricing.spike_ppm_per_minute` from the last
 *     ACCEPTED tick is stored as rejected, not published, audited and logged at error. The old
 *     price then goes stale and trading stops (the safe default). A rejected tick never becomes
 *     the baseline, so a bad feed cannot creep in; a staff ingest re-baselines (W-7);
 *   - otherwise the tick is recorded and published through the same `publishNow` as staff use
 *     (an active manual price still wins).
 * Backup source / failover waits for a real provider (P3-20, Q7).
 */
@Injectable()
export class PriceFeedPoller {
  private readonly logger = new Logger('PriceFeedPoller');

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(PricingService) private readonly pricing: PricingService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Polls every instrument whose last tick (accepted or not) is older than the interval. */
  async pollIfDue(): Promise<PollOutcome[]> {
    const seconds = await this.settings.getInt('pricing.feed_poll_seconds');
    if (seconds <= 0) return [];
    const outcomes: PollOutcome[] = [];
    for (const instrument of INSTRUMENTS) {
      if (await this.isDue(instrument, seconds)) outcomes.push(await this.pollInstrument(instrument));
    }
    return outcomes;
  }

  async pollInstrument(instrument: InstrumentCode): Promise<PollOutcome> {
    let obs: FeedObservation;
    try {
      obs = await this.pricing.fetchFeed(instrument);
    } catch {
      this.logger.warn(`price feed unavailable for ${instrument}; the last price stays until it goes stale`);
      return { instrument, result: 'FEED_UNAVAILABLE' };
    }
    return withTransaction(this.db, async (trx) => {
      // Two worker instances never judge the same instrument's baseline at once.
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`price-poll:${instrument}`}, 0))`.execute(trx);
      const spikePpm = await this.settings.getBigInt('pricing.spike_ppm_per_minute', trx);
      const baseline = await this.pricing.latestTick(instrument, trx);
      if (baseline && isPriceSpike(baseline.midToman, obs.midToman, asPpm(spikePpm))) {
        await this.reject(trx, obs, baseline.midToman, spikePpm);
        return { instrument, result: 'SPIKE_REJECTED' as const };
      }
      await this.pricing.recordTick(trx, obs);
      const published = await this.pricing.publishNow(trx, { instrument, actor: { type: 'system' } });
      if (!published.ok) {
        this.logger.warn(`price for ${instrument} recorded but not published: ${published.message}`);
        return { instrument, result: 'PUBLISH_REFUSED' as const };
      }
      return { instrument, result: 'PUBLISHED' as const };
    });
  }

  private async isDue(instrument: InstrumentCode, seconds: number): Promise<boolean> {
    const { rows } = await sql<{ due: boolean }>`
      SELECT COALESCE(max(ingested_at) <= now() - make_interval(secs => ${seconds}), true) AS due
        FROM price_ticks WHERE instrument_code = ${instrument}`.execute(this.db);
    return rows[0]?.due === true;
  }

  private async reject(trx: Db, obs: FeedObservation, acceptedMid: bigint, spikePpm: bigint): Promise<void> {
    const tick = await trx
      .insertInto('price_ticks')
      .values({ instrument_code: obs.instrument, source_code: 'PRIMARY', mid_toman: obs.midToman, observed_at: obs.observedAt, rejected_reason: 'SPIKE' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'system',
        actorId: null,
        action: 'pricing.tick.rejected',
        entityType: 'price_tick',
        entityId: tick.id.toString(),
        after: { instrument: obs.instrument, reason: 'SPIKE', midToman: obs.midToman.toString(), acceptedMidToman: acceptedMid.toString(), spikePpm: spikePpm.toString() },
        ip: null,
        userAgent: null,
      },
      trx,
    );
    this.logger.error(
      `price spike rejected for ${obs.instrument}: ${obs.midToman} vs accepted ${acceptedMid} (limit ${spikePpm} ppm). ` +
        'Not published; prices go stale until a staff ingest or manual price.',
    );
  }
}
