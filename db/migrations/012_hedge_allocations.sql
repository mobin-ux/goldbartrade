-- 012_hedge_allocations.sql
-- Phase 4 slice 4: hedge ↔ customer order allocations (M:N) and the manager's decision on a
-- counterparty split proposal (docs/specs/PHASE_4_PLAN.md §1.3, P4-5, P4-6).

-- ---------------------------------------------------------------------------
-- Allocations. Unallocating stamps released_* (rows are never deleted); at most one live
-- allocation per (trade, order).
-- ---------------------------------------------------------------------------
CREATE TABLE hedge_allocations (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  hedge_trade_id  uuid NOT NULL REFERENCES hedge_trades (id),
  order_id        uuid NOT NULL REFERENCES orders (id),
  quantity        bigint NOT NULL CHECK (quantity > 0),
  created_by      uuid NOT NULL REFERENCES staff_users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  released_by     uuid REFERENCES staff_users (id),
  released_at     timestamptz,
  release_reason  text CHECK (release_reason IS NULL OR length(release_reason) <= 500),
  CONSTRAINT hedge_allocations_release_shape CHECK ((released_at IS NULL) = (released_by IS NULL))
);
CREATE UNIQUE INDEX hedge_allocations_live_uq ON hedge_allocations (hedge_trade_id, order_id) WHERE released_at IS NULL;
CREATE INDEX hedge_allocations_order_idx ON hedge_allocations (order_id) WHERE released_at IS NULL;

CREATE OR REPLACE FUNCTION hedge_allocations_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['released_by', 'released_at', 'release_reason'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hedge allocations cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.released_at IS NOT NULL THEN
    RAISE EXCEPTION 'hedge allocation % is already released', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'hedge allocation % is immutable apart from its release', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hedge_allocations_guard_bud BEFORE UPDATE OR DELETE ON hedge_allocations
  FOR EACH ROW EXECUTE FUNCTION hedge_allocations_guard();
CREATE TRIGGER hedge_allocations_no_truncate BEFORE TRUNCATE ON hedge_allocations
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Manager decisions on a proposal (P4-6): what the server ranked, what was accepted, and why
-- a net trade was chosen above the back-to-back threshold. Append-only.
-- ---------------------------------------------------------------------------
CREATE TABLE hedge_proposal_decisions (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  instrument_code        text NOT NULL REFERENCES instruments (code),
  side                   text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  quantity               bigint NOT NULL CHECK (quantity > 0),
  suggested_policy       text NOT NULL CHECK (suggested_policy IN ('BACK_TO_BACK', 'NET')),
  chosen_policy          text NOT NULL CHECK (chosen_policy IN ('BACK_TO_BACK', 'NET')),
  back_to_back_above     bigint NOT NULL,
  reason                 text CHECK (reason IS NULL OR length(reason) BETWEEN 1 AND 500),
  quotes_json            jsonb NOT NULL,
  proposal_json          jsonb NOT NULL,
  accepted_json          jsonb NOT NULL,
  deviates_from_proposal boolean NOT NULL,
  decided_by             uuid NOT NULL REFERENCES staff_users (id),
  created_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hedge_proposal_net_reason CHECK (
    NOT (suggested_policy = 'BACK_TO_BACK' AND chosen_policy = 'NET') OR reason IS NOT NULL)
);
CREATE TRIGGER hedge_proposal_decisions_no_mutation BEFORE UPDATE OR DELETE ON hedge_proposal_decisions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER hedge_proposal_decisions_no_truncate BEFORE TRUNCATE ON hedge_proposal_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

ALTER TABLE hedge_trades ADD COLUMN proposal_decision_id uuid REFERENCES hedge_proposal_decisions (id);

SELECT app_grant('hedge_allocations', 'SELECT, INSERT, UPDATE');
SELECT app_grant('hedge_proposal_decisions', 'SELECT, INSERT');
