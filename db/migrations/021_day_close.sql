-- 021_day_close.sql — Phase 5 slice 4b: resolving reconciliation cases and closing a business day
-- (P5-6, P5-7, P5-8, P5-22…P5-25; ADR 0011). Forward-only.
--
-- Cases are resolved by the run (evidence changed) or by a person with evidence the server checks:
-- a manual match, an approved correcting journal, or a covering treasury transfer. Timing items may
-- be carried forward through second approval. A day closes through `CLOSE_BUSINESS_DAY`.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  -- P5-22: a timing item may be carried at most this many days past its business date
  ('reconciliation.carry_forward_max_days', '3', 'integer', false)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Correcting journals (P5-8, P5-25): one per case, lines from a fixed template, insert-only.
-- ---------------------------------------------------------------------------
CREATE TABLE correcting_journals (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  case_id              uuid NOT NULL UNIQUE REFERENCES reconciliation_cases (id),
  template             text NOT NULL CHECK (template IN ('BANK_IN_TO_SUSPENSE', 'BANK_OUT_TO_EXPENSES', 'BANK_OUT_FROM_SUSPENSE')),
  bank_kind            text NOT NULL CHECK (bank_kind IN ('customer_funds_bank', 'operating_bank')),
  -- net movement of the bank account, debit-positive (money in); never zero
  bank_net_irr         bigint NOT NULL CHECK (bank_net_irr <> 0),
  note                 text NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  journal_id           uuid NOT NULL UNIQUE REFERENCES ledger_journals (id),
  approval_request_id  uuid NOT NULL UNIQUE REFERENCES approval_requests (id),
  requested_by         uuid NOT NULL REFERENCES staff_users (id),
  approved_by          uuid NOT NULL REFERENCES staff_users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT correcting_journals_maker_checker CHECK (requested_by <> approved_by),
  CONSTRAINT correcting_journals_template_sign CHECK (
    (template = 'BANK_IN_TO_SUSPENSE') = (bank_net_irr > 0))
);
CREATE TRIGGER correcting_journals_no_mutation BEFORE UPDATE OR DELETE ON correcting_journals
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER correcting_journals_no_truncate BEFORE TRUNCATE ON correcting_journals
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- An approved correction of a customer-funds bank difference may touch that account (P5-1, P5-25).
CREATE OR REPLACE FUNCTION ledger_customer_funds_journal_types() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'DEPOSIT', 'WITHDRAWAL_PAID', 'TREASURY_TRANSFER', 'CORRECTING_JOURNAL',
    'REVERSAL:DEPOSIT', 'REVERSAL:WITHDRAWAL_PAID', 'REVERSAL:TREASURY_TRANSFER', 'REVERSAL:CORRECTING_JOURNAL'
  ]::text[]
$$;

-- ---------------------------------------------------------------------------
-- Statement lines: a line may be matched to the correcting journal that explains it, and a manual
-- match records who made it (NULL = matched automatically by tracking number).
-- ---------------------------------------------------------------------------
ALTER TABLE bank_statement_rows DROP CONSTRAINT bank_statement_rows_matched_kind_check;
ALTER TABLE bank_statement_rows
  ADD CONSTRAINT bank_statement_rows_matched_kind_check CHECK (matched_kind IN (
    'deposit', 'withdrawal', 'treasury_transfer', 'expense', 'capital_movement', 'hedge_cash_leg', 'correcting_journal')),
  ADD COLUMN matched_by uuid REFERENCES staff_users (id),
  ADD CONSTRAINT bank_statement_rows_matched_by_shape CHECK (matched_by IS NULL OR matched_kind IS NOT NULL);

CREATE OR REPLACE FUNCTION bank_statement_rows_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  links constant text[] := ARRAY['matched_deposit_id', 'statement_id', 'matched_kind', 'matched_id',
                                 'matched_journal_id', 'matched_at', 'matched_by'];
  col text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'bank statement rows cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - links) <> (to_jsonb(OLD) - links) THEN
    RAISE EXCEPTION 'bank statement row % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  FOREACH col IN ARRAY links LOOP
    IF to_jsonb(OLD) -> col <> 'null'::jsonb AND to_jsonb(OLD) -> col IS DISTINCT FROM to_jsonb(NEW) -> col THEN
      RAISE EXCEPTION 'bank statement row %: % is already set', OLD.id, col USING ERRCODE = 'restrict_violation';
    END IF;
  END LOOP;
  -- matched_by is written together with the match, never added to an automatic match later
  IF OLD.matched_kind IS NOT NULL AND OLD.matched_by IS NULL AND NEW.matched_by IS NOT NULL THEN
    RAISE EXCEPTION 'bank statement row %: matched_by is already decided', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Cases: what resolved them, and the approval that carried them forward.
-- ---------------------------------------------------------------------------
ALTER TABLE reconciliation_cases
  ADD COLUMN resolved_ref_type text CHECK (resolved_ref_type IN ('bank_statement_row', 'correcting_journal', 'treasury_transfer')),
  ADD COLUMN resolved_ref_id uuid,
  ADD COLUMN carry_approval_request_id uuid REFERENCES approval_requests (id),
  ADD CONSTRAINT reconciliation_cases_ref_shape CHECK (
    (resolved_ref_type IS NULL) = (resolved_ref_id IS NULL)
    AND (resolved_ref_type IS NULL OR state = 'RESOLVED')),
  -- a person resolves with evidence; the run resolves only by evidence changing
  ADD CONSTRAINT reconciliation_cases_person_resolution CHECK (
    resolved_by IS NULL OR (resolution IN ('MATCHED', 'CORRECTED') AND resolved_ref_type IS NOT NULL)),
  ADD CONSTRAINT reconciliation_cases_carried_approval CHECK (
    state <> 'CARRIED_FORWARD' OR carry_approval_request_id IS NOT NULL);
CREATE INDEX reconciliation_cases_carried_idx ON reconciliation_cases (carried_until) WHERE state = 'CARRIED_FORWARD';

CREATE OR REPLACE FUNCTION reconciliation_cases_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'resolved_run_id', 'resolved_by', 'resolution', 'resolved_at',
                                   'carried_until', 'note', 'version', 'updated_at',
                                   'resolved_ref_type', 'resolved_ref_id', 'carry_approval_request_id'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reconciliation cases cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state = 'RESOLVED' THEN
    RAISE EXCEPTION 'reconciliation case % is resolved', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'reconciliation case % figures are immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'reconciliation case % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Business days: a day closes only after every earlier day has closed (P5-23).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION business_days_close_in_order() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state = 'CLOSED' AND OLD.state <> 'CLOSED'
     AND EXISTS (SELECT 1 FROM business_days d WHERE d.business_date < NEW.business_date AND d.state <> 'CLOSED') THEN
    RAISE EXCEPTION 'business day % cannot close before an earlier day', NEW.business_date USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_days_close_in_order_bu BEFORE UPDATE ON business_days
  FOR EACH ROW EXECUTE FUNCTION business_days_close_in_order();

SELECT app_grant('correcting_journals', 'SELECT, INSERT');
