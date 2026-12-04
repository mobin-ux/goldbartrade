-- 022_counterparty_statements.sql — Phase 5 slice 4c: counterparty statements (P5-14, P5-26).
-- Forward-only.
--
-- Finance enters the balance each counterparty states for a business day, per unit, signed like
-- our derived balance (positive: the counterparty owes us). The nightly run compares it with the
-- balance derived from the journals of that counterparty's hedge trades at the day's cutoff.

CREATE TABLE counterparty_statements (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  counterparty_id  uuid NOT NULL REFERENCES counterparties (id),
  business_date    date NOT NULL,
  unit             text NOT NULL CHECK (unit IN ('IRR', 'XAU750_MG', 'EMAMI_PC')),
  -- a typo is fixed by a new revision; the highest revision counts, every revision is kept
  revision         integer NOT NULL CHECK (revision >= 1),
  stated_net       bigint NOT NULL,
  note             text CHECK (note IS NULL OR length(note) <= 1000),
  entered_by       uuid NOT NULL REFERENCES staff_users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT counterparty_statements_revision_uq UNIQUE (counterparty_id, business_date, unit, revision)
);
CREATE INDEX counterparty_statements_day_idx ON counterparty_statements (business_date);

-- The metal unit must be the counterparty's own; Rial is always allowed.
CREATE OR REPLACE FUNCTION counterparty_statements_unit_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit <> 'IRR' AND NOT EXISTS (SELECT 1 FROM counterparties c WHERE c.id = NEW.counterparty_id AND c.unit = NEW.unit) THEN
    RAISE EXCEPTION 'counterparty_statements: unit % is not traded with this counterparty', NEW.unit
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER counterparty_statements_unit_bi BEFORE INSERT ON counterparty_statements
  FOR EACH ROW EXECUTE FUNCTION counterparty_statements_unit_guard();
CREATE TRIGGER counterparty_statements_no_mutation BEFORE UPDATE OR DELETE ON counterparty_statements
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER counterparty_statements_no_truncate BEFORE TRUNCATE ON counterparty_statements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- A missing statement is a case of its own (amount 0, like a missing bank statement).
ALTER TABLE reconciliation_cases DROP CONSTRAINT reconciliation_cases_kind_check;
ALTER TABLE reconciliation_cases ADD CONSTRAINT reconciliation_cases_kind_check CHECK (kind IN (
  'BANK_UNMATCHED_LINE', 'BANK_UNMATCHED_JOURNAL', 'BANK_BALANCE_DIFF', 'BANK_STATEMENT_MISSING',
  'SEGREGATION_SHORTFALL', 'SEGREGATION_EXCESS', 'VAULT_COUNT_MISSING', 'LEDGER_SNAPSHOT_DIFF',
  'COUNTERPARTY_DIFF', 'COUNTERPARTY_STATEMENT_MISSING'));
ALTER TABLE reconciliation_cases DROP CONSTRAINT reconciliation_cases_amount_ck;
ALTER TABLE reconciliation_cases ADD CONSTRAINT reconciliation_cases_amount_ck CHECK (
  amount <> 0 OR kind IN ('BANK_STATEMENT_MISSING', 'VAULT_COUNT_MISSING', 'COUNTERPARTY_STATEMENT_MISSING'));

SELECT app_grant('counterparty_statements', 'SELECT, INSERT');
