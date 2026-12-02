import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';

/**
 * A bank tracking number identifies one movement at one bank. Every company bank movement the
 * treasury records (transfers, expenses, capital movements) and every withdrawal payout must use a
 * different one, so slice 3 can match each statement line to exactly one journal.
 *
 * `pending` also counts RECORD_EXPENSE / CAPITAL_MOVEMENT requests still awaiting approval, so a
 * second request with the same number is refused at once rather than at approval.
 */
export async function bankTrackingInUse(db: Db, bankCode: string, trackingNumber: string, pending: boolean): Promise<boolean> {
  const { rows } = await sql<{ used: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM treasury_transfers WHERE bank_code = ${bankCode} AND tracking_number = ${trackingNumber}
      UNION ALL
      SELECT 1 FROM expenses WHERE bank_code = ${bankCode} AND tracking_number = ${trackingNumber}
      UNION ALL
      SELECT 1 FROM capital_movements WHERE bank_code = ${bankCode} AND tracking_number = ${trackingNumber}
      UNION ALL
      SELECT 1 FROM withdrawals WHERE paid_bank_code = ${bankCode} AND paid_tracking_number = ${trackingNumber}
      UNION ALL
      SELECT 1
        FROM approval_requests r
        JOIN company_operating_accounts o ON o.id::text = r.payload_json->>'operatingAccountId'
       WHERE ${pending}
         AND r.state = 'PENDING'
         AND r.type IN ('RECORD_EXPENSE', 'CAPITAL_MOVEMENT')
         AND o.bank_code = ${bankCode}
         AND r.payload_json->>'trackingNumber' = ${trackingNumber}
    ) AS used`.execute(db);
  return rows[0]?.used === true;
}
