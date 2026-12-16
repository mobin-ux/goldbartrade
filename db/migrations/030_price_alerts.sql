-- 030_price_alerts.sql — Phase 6 slice a: customer price alerts (PriceAlert.dc.html).
-- Forward-only.
--
-- A customer asks to be told when the published BUY price of an instrument rises above or falls
-- below a target. Each new published price is checked by an outbox consumer (`price.published`);
-- an alert that is crossed turns itself off and leaves an in-app notification (P6-3: no SMS).
-- The customer may turn an alert back on. Alerts hold no money.

CREATE TABLE price_alerts (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id           uuid NOT NULL REFERENCES customers (id),
  instrument_code       text NOT NULL REFERENCES instruments (code),
  direction             text NOT NULL CHECK (direction IN ('ABOVE', 'BELOW')),
  target_toman          bigint NOT NULL CHECK (target_toman > 0),
  active                boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  triggered_at          timestamptz,
  triggered_price_toman bigint CHECK (triggered_price_toman IS NULL OR triggered_price_toman > 0),
  CHECK ((triggered_at IS NULL) = (triggered_price_toman IS NULL))
);
CREATE INDEX price_alerts_customer_idx ON price_alerts (customer_id, created_at DESC, id);
-- The consumer reads only the active alerts of the instrument that was just published.
CREATE INDEX price_alerts_active_idx ON price_alerts (instrument_code, direction, target_toman)
  WHERE active;

SELECT app_grant('price_alerts', 'SELECT, INSERT, UPDATE');

-- How many alerts a customer may have turned on at once (an input limit, not a money rule).
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('alerts.max_active_per_customer', '10', 'integer', false);
