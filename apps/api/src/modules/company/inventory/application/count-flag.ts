import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';

/** P4-4: an OPEN COUNT_DIFF reconciliation item turns auto-approval off until resolved or waived. */
export async function hasOpenCountDiff(db: Db): Promise<boolean> {
  const { rows } = await sql<{ open: boolean }>`
    SELECT EXISTS (SELECT 1 FROM reconciliation_items WHERE kind = 'COUNT_DIFF' AND state = 'OPEN') AS open`.execute(db);
  return rows[0]?.open === true;
}
