import type { Db } from '../../../db/kysely.js';

/**
 * P5-19: has this bank tracking number already been recorded for any company bank movement
 * (withdrawal payout, treasury transfer, expense, capital movement)? Reads the register that
 * migration 018 maintains by trigger; its primary key is the final guard, this check only turns a
 * duplicate into a clean refusal before anything is written.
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
