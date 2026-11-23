-- 007_orders.sql
-- Phase 3 slices 3–4: orders (OMS) and their append-only timeline.
-- State machine (brief §9):
--   PENDING_REVIEW -> CLAIMED -> APPROVING -> COMPLETED
--   exits: REJECTED | EXPIRED | FAILED | MANUAL_REVIEW
-- Money figures are copied from the consumed quote and never change afterwards; the review
-- deadline is fixed at submit (claiming never extends it). Holds and settlement are ledger
-- journals caused by ('order', id).

CREATE TABLE orders (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  human_code           text NOT NULL UNIQUE CHECK (human_code ~ '^SG-[0-9A-F]{12}$'),
  customer_id          uuid NOT NULL REFERENCES customers (id),
  quote_id             uuid NOT NULL UNIQUE REFERENCES quotes (id),
  instrument_code      text NOT NULL REFERENCES instruments (code),
  side                 text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  state                text NOT NULL CHECK (state IN (
                         'PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'COMPLETED',
                         'REJECTED', 'EXPIRED', 'FAILED', 'MANUAL_REVIEW')),
  -- mg of 750-equivalent gold or whole coins.
  quantity             bigint NOT NULL CHECK (quantity > 0),
  locked_price_toman   bigint NOT NULL CHECK (locked_price_toman > 0),
  reference_mid_toman  bigint NOT NULL CHECK (reference_mid_toman > 0),
  fee_ppm              bigint NOT NULL CHECK (fee_ppm >= 0 AND fee_ppm < 1000000),
  -- Rial. BUY: total = notional + fee (held from available IRR). SELL: total = notional − fee.
  notional_irr         bigint NOT NULL CHECK (notional_irr > 0),
  fee_irr              bigint NOT NULL CHECK (fee_irr >= 0),
  total_irr            bigint NOT NULL CHECK (total_irr > 0),
  review_deadline      timestamptz NOT NULL,
  claimed_by           uuid REFERENCES staff_users (id),
  claimed_at           timestamptz,
  decided_by           uuid REFERENCES staff_users (id),
  decided_at           timestamptz,
  reject_reason_code   text CHECK (reject_reason_code IS NULL OR reject_reason_code IN (
                         'PRICE_MOVE', 'CAPACITY_OR_LIQUIDITY', 'ACCOUNT_RESTRICTION', 'SUSPECTED_FRAUD', 'OTHER')),
  reject_note          text CHECK (reject_note IS NULL OR length(reject_note) <= 1000),
  risk_flags           jsonb NOT NULL DEFAULT '{}',
  auto_approved        boolean NOT NULL DEFAULT false,
  journal_id           uuid REFERENCES ledger_journals (id),
  version              integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_total_shape CHECK (
    (side = 'BUY' AND total_irr = notional_irr + fee_irr)
    OR (side = 'SELL' AND total_irr = notional_irr - fee_irr)
  ),
  CONSTRAINT orders_deadline_after_creation CHECK (review_deadline > created_at),
  CONSTRAINT orders_claimed_has_claimant CHECK (state <> 'CLAIMED' OR (claimed_by IS NOT NULL AND claimed_at IS NOT NULL)),
  CONSTRAINT orders_completed_has_journal CHECK (state <> 'COMPLETED' OR journal_id IS NOT NULL),
  CONSTRAINT orders_rejected_has_reason CHECK (state <> 'REJECTED' OR reject_reason_code IS NOT NULL)
);

CREATE INDEX orders_open_deadline_idx ON orders (review_deadline)
  WHERE state IN ('PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'MANUAL_REVIEW');
CREATE INDEX orders_customer_idx ON orders (customer_id, created_at DESC);
CREATE INDEX orders_open_buy_idx ON orders (instrument_code)
  WHERE side = 'BUY' AND state IN ('PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'MANUAL_REVIEW');

-- No DELETE. Terminal orders are frozen. Copied money figures, the quote link, the customer and
-- the review deadline never change; the settlement journal is set once.
CREATE OR REPLACE FUNCTION orders_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY[
    'state', 'claimed_by', 'claimed_at', 'decided_by', 'decided_at', 'reject_reason_code',
    'reject_note', 'risk_flags', 'auto_approved', 'journal_id', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'orders cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state IN ('COMPLETED', 'REJECTED', 'EXPIRED', 'FAILED') THEN
    RAISE EXCEPTION 'order % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'order % figures are immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.journal_id IS NOT NULL AND NEW.journal_id IS DISTINCT FROM OLD.journal_id THEN
    RAISE EXCEPTION 'order % settlement journal is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'order % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_guard_bud BEFORE UPDATE OR DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_guard();
CREATE TRIGGER orders_no_truncate BEFORE TRUNCATE ON orders
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Timeline for AdminOrderDetail (quote_locked, reserved, queued, claimed, approved, …).
CREATE TABLE order_events (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id    uuid NOT NULL REFERENCES orders (id),
  kind        text NOT NULL,
  actor_type  text NOT NULL CHECK (actor_type IN ('customer', 'staff', 'system')),
  actor_id    uuid,
  data_json   jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, created_at, id);

CREATE TRIGGER order_events_no_mutation BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER order_events_no_truncate BEFORE TRUNCATE ON order_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- quotes.consumed_order_id now points at orders (006 left it unconstrained). Deferred so the
-- quote may be marked consumed in the same transaction that inserts the order.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_consumed_order_fk') THEN
    ALTER TABLE quotes
      ADD CONSTRAINT quotes_consumed_order_fk FOREIGN KEY (consumed_order_id) REFERENCES orders (id)
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
SELECT app_grant('orders', 'SELECT, INSERT, UPDATE');
SELECT app_grant('order_events', 'SELECT, INSERT');
