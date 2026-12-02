import type { Db } from '../../../db/kysely.js';

/**
 * P5-19: has this bank tracking number already been recorded for any company bank movement
 * (withdrawal payout, treasury transfer, expense, capital movement, hedge cash leg)? Reads the
 * register that migrations 018/019 maintain by trigger; its primary key is the final guard, this
 * check only turns a duplicate into a clean refusal before anything is written.
 */
export async function bankReferenceTaken(db: Db, bankCode: string, trackingNumber: string): Promise<boolean> {
  const row = await db
    .selectFrom('company_bank_references')
    .select('source_id')
    .where('bank_code', '=', bankCode)
    .where('tracking_number', '=', trackingNumber)
    .executeTakeFirst();
  return row !== undefined;
}

export interface OperatingBankAccount {
  id: string;
  bank_code: string;
  iban: string;
}

/**
 * The real operating account a company payment went through (P5-2): the one named, or the oldest
 * active one. `null` when none is active (or the named one is not).
 */
export async function activeOperatingAccount(db: Db, id: string | undefined): Promise<OperatingBankAccount | null> {
  let q = db.selectFrom('company_operating_accounts').select(['id', 'bank_code', 'iban']).where('active', '=', true);
  q = id ? q.where('id', '=', id) : q.orderBy('created_at').limit(1);
  return (await q.executeTakeFirst()) ?? null;
}
