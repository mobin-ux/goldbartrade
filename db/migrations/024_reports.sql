-- 024_reports.sql — Phase 5 slice 6b: generated report files (P5-15, P5-32).
-- Forward-only.
--
-- One row per generated file. The bytes live in object storage under `object_key`; the row keeps
-- what is needed to list it and to check a download (size and sha256). Rows are never changed.

CREATE TABLE report_runs (
  id            uuid PRIMARY KEY,
  kind          text NOT NULL CHECK (kind IN (
                  'DAILY_TRADES', 'FEES', 'INVENTORY_COVERAGE', 'DEPOSITS_WITHDRAWALS', 'STAFF_ACTIVITY')),
  period_from   date NOT NULL,
  period_to     date NOT NULL,
  trigger       text NOT NULL CHECK (trigger IN ('SCHEDULE', 'STAFF')),
  requested_by  uuid REFERENCES staff_users (id),
  object_key    text NOT NULL UNIQUE CHECK (object_key ~ '^reports/[A-Z_]+/[0-9a-f-]{36}\.csv$'),
  content_type  text NOT NULL,
  size_bytes    integer NOT NULL CHECK (size_bytes >= 0),
  sha256        text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  row_count     integer NOT NULL CHECK (row_count >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_runs_period_ck CHECK (period_from <= period_to),
  CONSTRAINT report_runs_requester_ck CHECK ((trigger = 'STAFF') = (requested_by IS NOT NULL))
);
-- the nightly job makes each scheduled report once
CREATE UNIQUE INDEX report_runs_schedule_uq ON report_runs (kind, period_from, period_to) WHERE trigger = 'SCHEDULE';
CREATE INDEX report_runs_kind_idx ON report_runs (kind, created_at DESC);

CREATE TRIGGER report_runs_no_mutation BEFORE UPDATE OR DELETE ON report_runs
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER report_runs_no_truncate BEFORE TRUNCATE ON report_runs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

SELECT app_grant('report_runs', 'SELECT, INSERT');

-- P5-15: scheduled reports, nightly at 23:30 Tehran (cron, Asia/Tehran; read when the worker starts)
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('jobs.reports_cron', '"30 23 * * *"', 'string', false);
