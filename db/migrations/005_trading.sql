-- 005_trading.sql
-- Phase 3: market kills / special days, trading settings, capacity guards.
-- Quotes and orders land in the same phase (later slices) but schema starts here
-- so capacity and market status can ship with pricing.

-- ---------------------------------------------------------------------------
-- Market kill switches and special calendar days
-- ---------------------------------------------------------------------------
CREATE TABLE market_kill_switches (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  scope            text NOT NULL CHECK (scope IN ('GLOBAL', 'INSTRUMENT_SIDE')),
  instrument_code  text REFERENCES instruments (code),
  side             text CHECK (side IS NULL OR side IN ('BUY', 'SELL')),
  enabled          boolean NOT NULL DEFAULT true,
  reason           text,
  set_by           uuid NOT NULL REFERENCES staff_users (id),
  set_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kill_scope_shape CHECK (
    (scope = 'GLOBAL' AND instrument_code IS NULL AND side IS NULL)
    OR (scope = 'INSTRUMENT_SIDE' AND instrument_code IS NOT NULL AND side IS NOT NULL)
  )
);
CREATE UNIQUE INDEX market_kill_global_uq
  ON market_kill_switches ((1)) WHERE scope = 'GLOBAL' AND enabled;
CREATE UNIQUE INDEX market_kill_side_uq
  ON market_kill_switches (instrument_code, side)
  WHERE scope = 'INSTRUMENT_SIDE' AND enabled;

CREATE TABLE market_special_days (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  day               date NOT NULL,
  kind              text NOT NULL CHECK (kind IN ('HOLIDAY', 'SPECIAL')),
  open_time         time,
  close_time        time,
  extra_spread_ppm  bigint CHECK (extra_spread_ppm IS NULL OR extra_spread_ppm >= 0),
  order_cap_mg      bigint CHECK (order_cap_mg IS NULL OR order_cap_mg > 0),
  message_fa        text,
  created_by        uuid NOT NULL REFERENCES staff_users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (day)
);

-- Serialises approve-path capacity checks per instrument (brief §9).
CREATE TABLE capacity_guards (
  instrument_code  text PRIMARY KEY REFERENCES instruments (code)
);
INSERT INTO capacity_guards (instrument_code)
SELECT code FROM instruments
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Settings (Phase 3 plan P3-*)
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('trading.min_notional_toman',          '100000',       'integer', true),
  ('trading.expiry_action',               '"auto_reject"', 'string', true),
  ('trading.off_hours_auto_approval_cap_mg', '0',         'integer', true),
  ('market.closed_message_fa',            '"بازار بسته است"', 'string', false),
  ('market.reopen_alert_enabled',         'true',         'boolean', false),
  -- Dev/test spreads are applied by seed-dev; production still requires approval to publish.
  ('pricing.buy_spread_ppm',              '5000',         'integer', true),
  ('pricing.sell_spread_ppm',             '5000',         'integer', true);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
SELECT app_grant('market_kill_switches', 'SELECT, INSERT, UPDATE, DELETE');
SELECT app_grant('market_special_days', 'SELECT, INSERT, UPDATE, DELETE');
-- UPDATE is required by PostgreSQL for `SELECT … FOR UPDATE`; the table has no mutable columns.
SELECT app_grant('capacity_guards', 'SELECT, INSERT, UPDATE');
