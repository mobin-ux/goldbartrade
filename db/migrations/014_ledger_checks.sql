-- Step 2 slice 3: nightly ledger verification (brief §7 invariants 1, 3 and 6). Forward-only.
--
-- Owned by the ledger module (money-core). Findings live here rather than in the inventory
-- module's reconciliation_items (no module writes another module's tables); Phase 5
-- reconciliation reads both.

CREATE TABLE ledger_check_runs (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  trigger              text NOT NULL CHECK (trigger IN ('SCHEDULE', 'MANUAL')),
  requested_by         uuid REFERENCES staff_users (id),
  started_at           timestamptz NOT NULL DEFAULT now(),
  finished_at          timestamptz,
  outcome              text CHECK (outcome IN ('OK', 'DIFFERENCES')),
  balance_diffs        integer CHECK (balance_diffs >= 0),
  unit_imbalances      integer CHECK (unit_imbalances >= 0),
  coverage_shortfalls  integer CHECK (coverage_shortfalls >= 0),
  CONSTRAINT ledger_check_runs_manual_actor CHECK ((trigger = 'MANUAL') = (requested_by IS NOT NULL)),
  CONSTRAINT ledger_check_runs_finished_shape CHECK (
    (finished_at IS NULL) = (outcome IS NULL)
    AND (outcome IS NULL OR (balance_diffs IS NOT NULL AND unit_imbalances IS NOT NULL AND coverage_shortfalls IS NOT NULL)))
);
CREATE INDEX ledger_check_runs_started_idx ON ledger_check_runs (started_at DESC);

CREATE TABLE ledger_check_findings (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  run_id       uuid NOT NULL REFERENCES ledger_check_runs (id),
  kind         text NOT NULL CHECK (kind IN ('LEDGER_BALANCE_DIFF', 'LEDGER_UNIT_IMBALANCE', 'COVERAGE_SHORTFALL')),
  -- LEDGER_BALANCE_DIFF names the account; the per-unit kinds do not.
  account_id   uuid REFERENCES ledger_accounts (id),
  unit         text NOT NULL CHECK (unit IN ('IRR', 'XAU750_MG', 'EMAMI_PC')),
  -- BALANCE_DIFF: computed − cached; UNIT_IMBALANCE: signed net of all entries (debit +);
  -- COVERAGE_SHORTFALL: vault − customer liabilities (negative).
  amount       bigint NOT NULL CHECK (amount <> 0),
  state        text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'WAIVED', 'RESOLVED')),
  note         text CHECK (note IS NULL OR length(note) <= 1000),
  resolved_by  uuid REFERENCES staff_users (id),
  resolved_at  timestamptz,
  version      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_check_findings_account_shape CHECK ((kind = 'LEDGER_BALANCE_DIFF') = (account_id IS NOT NULL)),
  CONSTRAINT ledger_check_findings_resolved_shape CHECK (
    state = 'OPEN' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
-- At most one OPEN finding per problem: a re-run (next night, or manual) does not duplicate it.
-- Once waived or resolved, a recurrence opens a new finding.
CREATE UNIQUE INDEX ledger_check_findings_one_open_uq ON ledger_check_findings
  (kind, unit, COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE state = 'OPEN';
CREATE INDEX ledger_check_findings_open_idx ON ledger_check_findings (kind) WHERE state = 'OPEN';

-- Same discipline as reconciliation_items: figures immutable, only OPEN rows change, no deletes.
CREATE OR REPLACE FUNCTION ledger_check_findings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'note', 'resolved_by', 'resolved_at', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ledger check findings cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state <> 'OPEN' THEN
    RAISE EXCEPTION 'ledger check finding % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'ledger check finding % figures are immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'ledger check finding % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_check_findings_guard_bud BEFORE UPDATE OR DELETE ON ledger_check_findings
  FOR EACH ROW EXECUTE FUNCTION ledger_check_findings_guard();
CREATE TRIGGER ledger_check_findings_no_truncate BEFORE TRUNCATE ON ledger_check_findings
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- W-3: when the scheduled run happens (cron, Asia/Tehran). Read at worker start.
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('jobs.ledger_verify_cron', '"0 3 * * *"', 'string', false)
ON CONFLICT DO NOTHING;

SELECT app_grant('ledger_check_runs', 'SELECT, INSERT, UPDATE');
SELECT app_grant('ledger_check_findings', 'SELECT, INSERT, UPDATE');
