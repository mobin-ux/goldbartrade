import { Inject, Injectable } from '@nestjs/common';
import type { CustomerPreferences, CustomerPreferencesUpdate } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../platform/idempotency/idempotency.service.js';

/** The defaults of migration 032, used while a customer has no row. */
export const DEFAULT_PREFERENCES: CustomerPreferences = {
  notifyTransactions: true,
  notifyPriceAlerts: true,
  notifyNews: true,
  hideBalances: false,
  buyUnit: 'TOMAN',
};

/** Settings.dc.html: notification switches and display choices, kept per customer on the server. */
@Injectable()
export class PreferenceService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async get(customerId: string, trx?: Db): Promise<CustomerPreferences> {
    const row = await (trx ?? this.db)
      .selectFrom('customer_preferences')
      .select(['notify_transactions', 'notify_price_alerts', 'notify_news', 'hide_balances', 'buy_unit'])
      .where('customer_id', '=', customerId)
      .executeTakeFirst();
    if (!row) return { ...DEFAULT_PREFERENCES };
    return {
      notifyTransactions: row.notify_transactions,
      notifyPriceAlerts: row.notify_price_alerts,
      notifyNews: row.notify_news,
      hideBalances: row.hide_balances,
      buyUnit: row.buy_unit,
    };
  }

  async update(trx: Db, customerId: string, change: CustomerPreferencesUpdate, meta: RequestMeta): Promise<HandlerResult> {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`preferences:${customerId}`}, 0))`.execute(trx);
    const before = await this.get(customerId, trx);
    const after: CustomerPreferences = {
      notifyTransactions: change.notifyTransactions ?? before.notifyTransactions,
      notifyPriceAlerts: change.notifyPriceAlerts ?? before.notifyPriceAlerts,
      notifyNews: change.notifyNews ?? before.notifyNews,
      hideBalances: change.hideBalances ?? before.hideBalances,
      buyUnit: change.buyUnit ?? before.buyUnit,
    };
    const values = {
      notify_transactions: after.notifyTransactions,
      notify_price_alerts: after.notifyPriceAlerts,
      notify_news: after.notifyNews,
      hide_balances: after.hideBalances,
      buy_unit: after.buyUnit,
    };
    await trx
      .insertInto('customer_preferences')
      .values({ customer_id: customerId, ...values })
      .onConflict((oc) => oc.column('customer_id').doUpdateSet({ ...values, updated_at: sql<Date>`now()` }))
      .execute();
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customerId,
        action: 'customer.preferences_changed',
        entityType: 'customer',
        entityId: customerId,
        before: { ...before },
        after: { ...after },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { preferences: { ...after } } };
  }
}
