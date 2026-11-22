-- 003_pricing.sql
-- Pricing tables, instrument seed and the settings seed (brief §17).
-- Price step and minimum order live on `instruments` (canonical); they are intentionally
-- NOT duplicated as settings. Buy/sell spreads have NO seed value (no business number is
-- known): publishing a price requires spreads submitted through second approval.

CREATE TABLE price_sources (
  code         text PRIMARY KEY CHECK (code IN ('PRIMARY', 'BACKUP', 'MANUAL')),
  adapter_key  text NOT NULL,
  enabled      boolean NOT NULL DEFAULT true,
  priority     integer NOT NULL
);

CREATE TABLE price_ticks (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  instrument_code  text NOT NULL REFERENCES instruments (code),
  source_code      text NOT NULL REFERENCES price_sources (code),
  mid_toman        bigint NOT NULL CHECK (mid_toman > 0),
  observed_at      timestamptz NOT NULL,
  ingested_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_ticks_instrument_idx ON price_ticks (instrument_code, observed_at DESC);

CREATE TABLE published_prices (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  instrument_code       text NOT NULL REFERENCES instruments (code),
  mid_toman             bigint NOT NULL CHECK (mid_toman > 0),
  buy_spread_ppm        bigint NOT NULL CHECK (buy_spread_ppm >= 0),
  sell_spread_ppm       bigint NOT NULL CHECK (sell_spread_ppm >= 0),
  fee_ppm               bigint NOT NULL CHECK (fee_ppm >= 0),
  customer_buy_toman    bigint NOT NULL CHECK (customer_buy_toman > 0),
  customer_sell_toman   bigint NOT NULL CHECK (customer_sell_toman > 0),
  source_code           text NOT NULL REFERENCES price_sources (code),
  published_at          timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz
);
CREATE INDEX published_prices_instrument_idx ON published_prices (instrument_code, published_at DESC);
-- Published prices are audit evidence: append-only.
CREATE TRIGGER published_prices_no_mutation BEFORE UPDATE OR DELETE ON published_prices
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER published_prices_no_truncate BEFORE TRUNCATE ON published_prices
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

CREATE TABLE manual_prices (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  instrument_code       text NOT NULL REFERENCES instruments (code),
  mid_toman             bigint NOT NULL CHECK (mid_toman > 0),
  state                 text NOT NULL DEFAULT 'PENDING_APPROVAL'
                          CHECK (state IN ('PENDING_APPROVAL', 'ACTIVE', 'EXPIRED', 'CANCELLED')),
  created_by            uuid NOT NULL REFERENCES staff_users (id),
  approved_by           uuid REFERENCES staff_users (id),
  effective_until       timestamptz NOT NULL,
  approval_request_id   uuid REFERENCES approval_requests (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT manual_price_maker_not_checker CHECK (approved_by IS DISTINCT FROM created_by),
  CONSTRAINT manual_price_active_needs_approver CHECK (state <> 'ACTIVE' OR approved_by IS NOT NULL)
);
CREATE INDEX manual_prices_active_idx ON manual_prices (instrument_code, effective_until) WHERE state = 'ACTIVE';

-- ---------------------------------------------------------------------------
-- Seed: price sources and instruments
-- ---------------------------------------------------------------------------
INSERT INTO price_sources (code, adapter_key, enabled, priority) VALUES
  ('PRIMARY', 'http-primary', true, 1),
  ('BACKUP',  'http-backup',  true, 2),
  ('MANUAL',  'manual',       true, 0);

-- GOLD_750: quantity in mg of 750-equivalent gold, price per gram, step 1,000 Toman, minimum 0.1 g.
-- EMAMI_COIN: whole pieces, price per coin, step 100,000 Toman, minimum 1 coin.
INSERT INTO instruments (code, unit, name_fa, price_step_toman, min_order, enabled) VALUES
  ('GOLD_750',   'XAU750_MG', 'طلای ۱۸ عیار', 1000,   100, true),
  ('EMAMI_COIN', 'EMAMI_PC',  'سکه امامی',    100000, 1,   true);

-- ---------------------------------------------------------------------------
-- Seed: settings (brief §17 + Phase 1 plan §2.4). affects_money = true means any change
-- must go through the approvals module (second approval).
-- Units: ppm = parts per million (5000 = 0.5%); mg = milligrams; Toman = integer Toman.
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('fees.commission_ppm',                 '5000',        'integer', true),
  ('trading.desk_review_window_seconds',  '120',         'integer', false),
  ('trading.quote_validity_seconds',      '30',          'integer', true),
  ('trading.auto_approval_cap_mg',        '5000',        'integer', true),
  ('trading.auto_approval_cap_coins',     '1',           'integer', true),
  ('trading.price_tolerance_ppm',         '5500',        'integer', true),
  ('kyc.tier_limits', '{
      "L1": {"maxOrderMg": 10000,  "dailyBuyToman": 200000000,   "dailyWithdrawalToman": null},
      "L2": {"maxOrderMg": 50000,  "dailyBuyToman": 2000000000,  "dailyWithdrawalToman": 500000000},
      "L3": {"maxOrderMg": 200000, "dailyBuyToman": 10000000000, "dailyWithdrawalToman": 2000000000}
    }', 'json', true),
  ('payments.single_approver_cap_toman',  '300000000',   'integer', true),
  ('market.trading_hours', '{
      "timezone": "Asia/Tehran",
      "weekly": {
        "sat": [{"open": "09:00", "close": "22:00"}],
        "sun": [{"open": "09:00", "close": "22:00"}],
        "mon": [{"open": "09:00", "close": "22:00"}],
        "tue": [{"open": "09:00", "close": "22:00"}],
        "wed": [{"open": "09:00", "close": "22:00"}],
        "thu": [{"open": "09:00", "close": "18:00"}],
        "fri": [{"open": "10:00", "close": "14:00", "extraSpreadPpm": 2000, "orderCapMg": 50000}]
      },
      "closedOnOfficialHolidays": true
    }', 'json', true),
  ('hedging.policy', '{
      "backToBackAboveMg": 50000,
      "targetMg": 150000,
      "bandMg": 20000,
      "maxLongMg": 60000,
      "maxShortMg": 60000,
      "maxExposureToman": 1500000000,
      "maxOpenHours": 4
    }', 'json', true),
  ('treasury.floors', '{
      "minCompanyGoldMg": 100000,
      "freeLiquidityToman": 1000000000,
      "profitToGoldPpm": 500000
    }', 'json', true),
  ('delivery.bar_sizes_mg',               '[1000, 2500, 5000, 10000, 20000]', 'json', true),
  ('pricing.staleness_seconds',           '60',          'integer', true),
  ('pricing.spike_ppm_per_minute',        '15000',       'integer', true),
  ('security.staff_lockout_failed_attempts', '5',        'integer', false),
  ('security.staff_lockout_minutes',      '15',          'integer', false),
  ('security.staff_idle_logout_minutes',  '30',          'integer', false),
  ('security.staff_session_max_hours',     '12',          'integer', false),
  ('security.staff_ip_allowlist_enforced', 'true',       'boolean', false),
  ('security.otp_ttl_seconds',            '120',         'integer', false),
  ('security.otp_max_attempts',           '5',           'integer', false),
  ('security.otp_resend_cooldown_seconds', '60',         'integer', false),
  ('security.otp_max_requests_per_hour_per_mobile', '5',  'integer', false),
  ('security.otp_max_requests_per_hour_per_ip',     '20', 'integer', false),
  ('security.customer_session_ttl_hours', '720',         'integer', false);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
SELECT app_grant('price_sources', 'SELECT, UPDATE');
SELECT app_grant('price_ticks', 'SELECT, INSERT');
SELECT app_grant('published_prices', 'SELECT, INSERT');
SELECT app_grant('manual_prices', 'SELECT, INSERT, UPDATE');
