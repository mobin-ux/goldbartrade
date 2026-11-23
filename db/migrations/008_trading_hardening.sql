-- 008_trading_hardening.sql
-- Phase 3 slice 5: supervisory reporting switch (P3-8) and the customer trade watch list
-- ("no risk flag on the customer", brief §9 auto-approval gates).

-- ---------------------------------------------------------------------------
-- Supervisory reporting (P3-8). Off by default; when on, an UNKNOWN answer (or a timeout)
-- from the supervisory adapter parks the order in MANUAL_REVIEW with its hold kept.
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('trading.supervisory_enabled', 'false', 'boolean', true)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Customer trade watch list. A watched customer may still trade, but never auto-approved:
-- every order goes to the desk with the CUSTOMER_WATCH risk flag. Blocking stays
-- `customers.status`. Setting / clearing is audited by the application.
-- ---------------------------------------------------------------------------
CREATE TABLE customer_trade_watch (
  customer_id  uuid PRIMARY KEY REFERENCES customers (id),
  reason       text CHECK (reason IS NULL OR length(reason) <= 500),
  set_by       uuid NOT NULL REFERENCES staff_users (id),
  set_at       timestamptz NOT NULL DEFAULT now()
);

SELECT app_grant('customer_trade_watch', 'SELECT, INSERT, DELETE');
