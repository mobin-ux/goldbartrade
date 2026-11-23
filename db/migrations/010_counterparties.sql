-- 010_counterparties.sql
-- Phase 4 slice 2: counterparties (wholesalers, melt/assay workshops, coin dealers) the company
-- hedges with (docs/specs/PHASE_4_PLAN.md §1.2, P4-8, P4-12).
--
-- Credit limit and suspension change only through an approved request (P4-8, brief §13): the
-- guard below requires a matching approval_requests row id on every such change.

CREATE TABLE counterparties (
  id                           uuid PRIMARY KEY DEFAULT uuidv7(),
  name                         text NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 100),
  type                         text NOT NULL CHECK (type IN ('WHOLESALE', 'MELT_ASSAY', 'COIN')),
  -- lot unit: gold counterparties trade 750-equivalent mg, coin dealers whole coins
  unit                         text NOT NULL CHECK (unit IN ('XAU750_MG', 'EMAMI_PC')),
  -- { "mode": "PREPAY" | "DVP" | "PAY_AFTER_DELIVERY", "settlementDays": int, "feePpm": int }
  settlement_terms_json        jsonb NOT NULL,
  min_lot                      bigint NOT NULL CHECK (min_lot > 0),
  max_lot                      bigint NOT NULL,
  credit_limit_irr             bigint NOT NULL DEFAULT 0 CHECK (credit_limit_irr >= 0),
  -- Rial value of this counterparty's OPEN hedge trades (maintained by the hedging module)
  credit_used_irr              bigint NOT NULL DEFAULT 0 CHECK (credit_used_irr >= 0),
  weight_tolerance_mg_per_100g bigint NOT NULL DEFAULT 0 CHECK (weight_tolerance_mg_per_100g >= 0),
  status                       text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LIMITED', 'SUSPENDED')),
  status_reason                text CHECK (status_reason IS NULL OR length(status_reason) <= 500),
  status_approval_id           uuid REFERENCES approval_requests (id),
  credit_approval_id           uuid REFERENCES approval_requests (id),
  -- P4-12: 0–100, recomputed from metrics_json with the `counterparties.score` tunables
  score                        integer NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  -- { "fillRatePpm": int, "avgDelayHours": int, "assayDiffRatePpm": int, "trades": int }
  metrics_json                 jsonb NOT NULL DEFAULT '{}',
  created_by                   uuid REFERENCES staff_users (id),
  version                      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT counterparties_lots CHECK (max_lot >= min_lot),
  CONSTRAINT counterparties_unit_type CHECK ((type = 'COIN') = (unit = 'EMAMI_PC'))
);
CREATE INDEX counterparties_type_status_idx ON counterparties (type, status);

CREATE OR REPLACE FUNCTION counterparties_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'counterparties cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.type <> OLD.type OR NEW.unit <> OLD.unit
     OR NEW.created_at <> OLD.created_at OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'counterparty % identity is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.credit_limit_irr <> OLD.credit_limit_irr AND (
       NEW.credit_approval_id IS NULL OR NEW.credit_approval_id IS NOT DISTINCT FROM OLD.credit_approval_id
       OR NOT EXISTS (SELECT 1 FROM approval_requests a
                       WHERE a.id = NEW.credit_approval_id AND a.type = 'UPDATE_COUNTERPARTY_CREDIT')) THEN
    RAISE EXCEPTION 'counterparty % credit limit changes only through an approved request', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.status = 'SUSPENDED') <> (OLD.status = 'SUSPENDED') AND (
       NEW.status_approval_id IS NULL OR NEW.status_approval_id IS NOT DISTINCT FROM OLD.status_approval_id
       OR NOT EXISTS (SELECT 1 FROM approval_requests a
                       WHERE a.id = NEW.status_approval_id AND a.type = 'SUSPEND_COUNTERPARTY')) THEN
    RAISE EXCEPTION 'counterparty % suspension changes only through an approved request', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'counterparty % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER counterparties_guard_bud BEFORE UPDATE OR DELETE ON counterparties
  FOR EACH ROW EXECUTE FUNCTION counterparties_guard();
CREATE TRIGGER counterparties_no_truncate BEFORE TRUNCATE ON counterparties
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Append-only timeline: created, terms changed, status / credit changes, score refreshes.
CREATE TABLE counterparty_events (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  counterparty_id      uuid NOT NULL REFERENCES counterparties (id),
  kind                 text NOT NULL,
  actor_type           text NOT NULL CHECK (actor_type IN ('staff', 'system')),
  actor_id             uuid,
  approval_request_id  uuid REFERENCES approval_requests (id),
  data_json            jsonb NOT NULL DEFAULT '{}',
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX counterparty_events_cp_idx ON counterparty_events (counterparty_id, created_at, id);
CREATE TRIGGER counterparty_events_no_mutation BEFORE UPDATE OR DELETE ON counterparty_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER counterparty_events_no_truncate BEFORE TRUNCATE ON counterparty_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- P4-12 score tunables (weights in ppm, sum 1,000,000; normalisation caps). Not money.
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('counterparties.score', '{
      "fillWeightPpm": 500000,
      "delayWeightPpm": 300000,
      "assayWeightPpm": 200000,
      "maxDelayHours": 72,
      "maxAssayDiffRatePpm": 100000
    }', 'json', false);

SELECT app_grant('counterparties', 'SELECT, INSERT, UPDATE');
SELECT app_grant('counterparty_events', 'SELECT, INSERT');
