import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';

/** The general manager's switch (P1-15). It changes only through `TwoPersonRuleService`. */
export const TWO_PERSON_SETTING = 'approvals.two_person_required';

/**
 * Is a second person required right now? Read from the database function its own triggers use, so a
 * service check and the database can never disagree. On unless the switch says otherwise.
 */
export async function twoPersonRequired(db: Db): Promise<boolean> {
  const { rows } = await sql<{ required: boolean }>`SELECT two_person_required() AS required`.execute(db);
  return rows[0]?.required !== false;
}
