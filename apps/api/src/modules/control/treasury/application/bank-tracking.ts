import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { bankReferenceTaken } from '../../../platform/bank-references/bank-references.js';

/**
 * P5-19: a bank tracking number identifies one movement at one bank. Recorded movements of every
 * kind (payouts, transfers, expenses, capital) are in the database register of migration 018,
 * whose primary key is the final guard; this check refuses a duplicate cleanly before writing.
 *
 * `pending` also counts RECORD_EXPENSE / CAPITAL_MOVEMENT requests still awaiting approval, so a
 * second request with the same number is refused at once rather than at approval. At approval
 * pass `false`: the request being approved is itself still PENDING.
 */
export async function bankTrackingInUse(db: Db, bankCode: string, trackingNumber: string, pending: boolean): Promise<boolean> {
  if (await bankReferenceTaken(db, bankCode, trackingNumber)) return true;
  if (!pending) return false;
  const { rows } = await sql<{ used: boolean }>`
    SELECT EXISTS (
      SELECT 1
        FROM approval_requests r
        JOIN company_operating_accounts o ON o.id::text = r.payload_json->>'operatingAccountId'
       WHERE r.state = 'PENDING'
         AND r.type IN ('RECORD_EXPENSE', 'CAPITAL_MOVEMENT')
         AND o.bank_code = ${bankCode}
         AND r.payload_json->>'trackingNumber' = ${trackingNumber}
    ) AS used`.execute(db);
  return rows[0]?.used === true;
}
