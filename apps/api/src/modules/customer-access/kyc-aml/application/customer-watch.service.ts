import { Inject, Injectable } from '@nestjs/common';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { AuditService } from '../../../platform/audit/audit.service.js';

export interface TradeWatch {
  reason: string | null;
  setBy: string;
  setAt: Date;
}

/**
 * Trade watch list (brief §9 "no risk flag on the customer"): a watched customer can still trade
 * but every order goes to the desk. Blocking is `customers.status`, not this list.
 */
@Injectable()
export class CustomerWatchService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async get(customerId: string, db: Db = this.db): Promise<TradeWatch | null> {
    const row = await db.selectFrom('customer_trade_watch').selectAll().where('customer_id', '=', customerId).executeTakeFirst();
    return row ? { reason: row.reason, setBy: row.set_by, setAt: row.set_at } : null;
  }

  async isWatched(customerId: string, db: Db = this.db): Promise<boolean> {
    return (await this.get(customerId, db)) !== null;
  }

  /** Returns false when the customer does not exist. */
  async set(
    trx: Db,
    input: { customerId: string; watched: boolean; reason: string | null; staffId: string },
    meta: RequestMeta,
  ): Promise<boolean> {
    const customer = await trx.selectFrom('customers').select('id').where('id', '=', input.customerId).forUpdate().executeTakeFirst();
    if (!customer) return false;
    const before = await this.get(input.customerId, trx);
    if (input.watched) {
      await trx
        .insertInto('customer_trade_watch')
        .values({ customer_id: input.customerId, reason: input.reason, set_by: input.staffId })
        .onConflict((oc) => oc.column('customer_id').doNothing())
        .execute();
    } else {
      await trx.deleteFrom('customer_trade_watch').where('customer_id', '=', input.customerId).execute();
    }
    if ((before !== null) !== input.watched) {
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: input.staffId,
          action: input.watched ? 'customer.trade_watch_set' : 'customer.trade_watch_cleared',
          entityType: 'customer',
          entityId: input.customerId,
          before: { watched: before !== null },
          after: { watched: input.watched, reason: input.reason },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
    }
    return true;
  }
}
