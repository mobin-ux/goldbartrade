-- 020_reconciliation.sql — Phase 5 slice 4a: business days, balance snapshots at the cutoff, nightly
-- reconciliation runs and their cases (P5-4, P5-5, P5-6; ADR 0010). Forward-only.
--
-- A business day is an Asia/Tehran date with a stored cutoff window. The run snapshots every
-- ledger balance at the cutoff, proves the banks, segregation and the vault count against it, and
-- records each problem as a case of that day. Closing the day (second approval) is slice 4b.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  -- P5-5: nightly reconciliation of the day just ended (cron, Asia/Tehran)
  ('jobs.reconcile_cron', '"30 0 * * *"', 'string', false),
  -- ADR 0010: a day is read only this long after its cutoff, so in-flight postings have committed
  ('reconciliation.cutoff_settle_seconds', '300', 'integer', false),
  -- P5-3: customer-funds excess allowed at the cutoff; 0 = the account must equal customer liabilities
  ('treasury.segregation_max_excess_toman', '0', 'integer', true)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Business days: OPEN <-> RECONCILED -> CLOSE_REQUESTED -> CLOSED (close in slice 4b)
-- ---------------------------------------------------------------------------
CREATE TABLE business_days (
  business_date              date PRIMARY KEY,
  cutoff_from                timestamptz NOT NULL,
  cutoff_to                  timestamptz NOT NULL,
  state                      text NOT NULL DEFAULT 'OPEN'
                               CHECK (state IN ('OPEN', 'RECONCILED', 'CLOSE_REQUESTED', 'CLOSED')),
  reconciled_at              timestamptz,
  closed_by                  uuid REFERENCES staff_users (id),
  closed_at                  timestamptz,
  close_approval_request_id  uuid REFERENCES approval_requests (id),
  version                    integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_days_window_ck CHECK (cutoff_from < cutoff_to),
  CONSTRAINT business_days_closed_shape CHECK (
    state <> 'CLOSED' OR (closed_by IS NOT NULL AND closed_at IS NOT NULL AND close_approval_request_id IS NOT NULL))
);

-- Windows never overlap, so every posting belongs to at most one day.
CREATE OR REPLACE FUNCTION business_days_no_overlap() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('business_days'));
  IF EXISTS (
    SELECT 1 FROM business_days d
     WHERE d.business_date <> NEW.business_date
       AND tstzrange(d.cutoff_from, d.cutoff_to) && tstzrange(NEW.cutoff_from, NEW.cutoff_to)
  ) THEN
    RAISE EXCEPTION 'business_days_overlap: % overlaps another business day', NEW.business_date
      USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_days_no_overlap_bi BEFORE INSERT ON business_days
  FOR EACH ROW EXECUTE FUNCTION business_days_no_overlap();

-- The date and window are fixed once created; a CLOSED day is final; no deletes.
CREATE OR REPLACE FUNCTION business_days_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'business days cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state = 'CLOSED' THEN
    RAISE EXCEPTION 'business day % is closed', OLD.business_date USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.business_date <> OLD.business_date OR NEW.cutoff_from <> OLD.cutoff_from OR NEW.cutoff_to <> OLD.cutoff_to
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'business day % window is immutable', OLD.business_date USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'business day % version must increase by one', OLD.business_date USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_days_guard_bud BEFORE UPDATE OR DELETE ON business_days
  FOR EACH ROW EXECUTE FUNCTION business_days_guard();
CREATE TRIGGER business_days_no_truncate BEFORE TRUNCATE ON business_days
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Balance of every ledger account at a day's cutoff (derived, insert-only).
-- ---------------------------------------------------------------------------
CREATE TABLE ledger_daily_balances (
  business_date  date NOT NULL REFERENCES business_days (business_date),
  account_id     uuid NOT NULL REFERENCES ledger_accounts (id),
  balance        bigint NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_date, account_id)
);
CREATE TRIGGER ledger_daily_balances_no_mutation BEFORE UPDATE OR DELETE ON ledger_daily_balances
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_daily_balances_no_truncate BEFORE TRUNCATE ON ledger_daily_balances
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Reconciliation runs (scheduled or on demand); a run is final once finished.
-- ---------------------------------------------------------------------------
CREATE TABLE reconciliation_runs (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  business_date   date NOT NULL REFERENCES business_days (business_date),
  trigger         text NOT NULL CHECK (trigger IN ('SCHEDULE', 'MANUAL')),
  requested_by    uuid REFERENCES staff_users (id),
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  outcome         text CHECK (outcome IN ('RECONCILED', 'OPEN')),
  cases_opened    integer CHECK (cases_opened >= 0),
  cases_resolved  integer CHECK (cases_resolved >= 0),
  blocking        integer CHECK (blocking >= 0),
  CONSTRAINT reconciliation_runs_manual_actor CHECK ((trigger = 'MANUAL') = (requested_by IS NOT NULL)),
  CONSTRAINT reconciliation_runs_finished_shape CHECK (
    (finished_at IS NULL) = (outcome IS NULL)
    AND (outcome IS NULL OR (cases_opened IS NOT NULL AND cases_resolved IS NOT NULL AND blocking IS NOT NULL)))
);
CREATE INDEX reconciliation_runs_day_idx ON reconciliation_runs (business_date, started_at DESC);

CREATE OR REPLACE FUNCTION reconciliation_runs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reconciliation runs cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.finished_at IS NOT NULL THEN
    RAISE EXCEPTION 'reconciliation run % is finished', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.business_date <> OLD.business_date OR NEW.trigger <> OLD.trigger
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by OR NEW.started_at <> OLD.started_at THEN
    RAISE EXCEPTION 'reconciliation run % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reconciliation_runs_guard_bud BEFORE UPDATE OR DELETE ON reconciliation_runs
  FOR EACH ROW EXECUTE FUNCTION reconciliation_runs_guard();
CREATE TRIGGER reconciliation_runs_no_truncate BEFORE TRUNCATE ON reconciliation_runs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Cases: one per problem found on a day. OPEN -> RESOLVED; OPEN -> CARRIED_FORWARD (slice 4b).
-- ---------------------------------------------------------------------------
CREATE TABLE reconciliation_cases (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  business_date    date NOT NULL REFERENCES business_days (business_date),
  kind             text NOT NULL CHECK (kind IN (
                     'BANK_UNMATCHED_LINE', 'BANK_UNMATCHED_JOURNAL', 'BANK_BALANCE_DIFF', 'BANK_STATEMENT_MISSING',
                     'SEGREGATION_SHORTFALL', 'SEGREGATION_EXCESS', 'VAULT_COUNT_MISSING', 'LEDGER_SNAPSHOT_DIFF',
                     'COUNTERPARTY_DIFF')),
  -- the problem's identity within the day: a statement line, journal:kind, account, IBAN, ...
  ref_key          text NOT NULL CHECK (length(ref_key) BETWEEN 1 AND 200),
  unit             text NOT NULL CHECK (unit IN ('IRR', 'XAU750_MG', 'EMAMI_PC')),
  -- signed difference (bank or count side minus ledger side); 0 only for a missing statement or count
  amount           bigint NOT NULL,
  state            text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'CARRIED_FORWARD', 'RESOLVED')),
  opened_run_id    uuid NOT NULL REFERENCES reconciliation_runs (id),
  resolved_run_id  uuid REFERENCES reconciliation_runs (id),
  resolved_by      uuid REFERENCES staff_users (id),
  resolution       text CHECK (resolution IN ('NO_LONGER_FOUND', 'MATCHED', 'CORRECTED')),
  resolved_at      timestamptz,
  carried_until    date,
  note             text CHECK (note IS NULL OR length(note) <= 1000),
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reconciliation_cases_amount_ck CHECK (
    amount <> 0 OR kind IN ('BANK_STATEMENT_MISSING', 'VAULT_COUNT_MISSING')),
  CONSTRAINT reconciliation_cases_resolved_shape CHECK (
    (state = 'RESOLVED') = (resolution IS NOT NULL AND resolved_at IS NOT NULL)
    -- resolved by a run (system) or by a person, never neither
    AND (state <> 'RESOLVED' OR resolved_run_id IS NOT NULL OR resolved_by IS NOT NULL)),
  CONSTRAINT reconciliation_cases_carried_shape CHECK ((state = 'CARRIED_FORWARD') = (carried_until IS NOT NULL))
);
-- At most one live case per problem and day: a re-run never duplicates it.
CREATE UNIQUE INDEX reconciliation_cases_one_live_uq ON reconciliation_cases (business_date, kind, ref_key)
  WHERE state IN ('OPEN', 'CARRIED_FORWARD');
CREATE INDEX reconciliation_cases_live_idx ON reconciliation_cases (business_date) WHERE state IN ('OPEN', 'CARRIED_FORWARD');

CREATE OR REPLACE FUNCTION reconciliation_cases_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'resolved_run_id', 'resolved_by', 'resolution', 'resolved_at',
                                   'carried_until', 'note', 'version', 'updated_at'];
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
CREATE TRIGGER reconciliation_cases_guard_bud BEFORE UPDATE OR DELETE ON reconciliation_cases
  FOR EACH ROW EXECUTE FUNCTION reconciliation_cases_guard();
CREATE TRIGGER reconciliation_cases_no_truncate BEFORE TRUNCATE ON reconciliation_cases
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Window reads: journals and statement lines by time.
CREATE INDEX IF NOT EXISTS ledger_journals_created_idx ON ledger_journals (created_at);
CREATE INDEX IF NOT EXISTS ledger_entries_created_idx ON ledger_entries (created_at);
CREATE INDEX IF NOT EXISTS bank_statement_rows_occurred_idx ON bank_statement_rows (occurred_at);

SELECT app_grant('business_days', 'SELECT, INSERT, UPDATE');
SELECT app_grant('ledger_daily_balances', 'SELECT, INSERT');
SELECT app_grant('reconciliation_runs', 'SELECT, INSERT, UPDATE');
SELECT app_grant('reconciliation_cases', 'SELECT, INSERT, UPDATE');
