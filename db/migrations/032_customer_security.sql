-- 032_customer_security.sql — Phase 6 slice c: app passcode, devices and customer settings
-- (Security.dc.html, Passcode.dc.html, Settings.dc.html). Forward-only.
--
-- The four-digit passcode is a re-entry lock checked on the server (brief §14, P6-4): off by
-- default; once on, a customer session idle for `security.passcode_relock_minutes` is locked and
-- every customer request is refused until the passcode is entered. Too many wrong passcodes revoke
-- that session (sign in again by SMS). Setting, changing or turning it off needs an SMS step-up.
-- No money is held here.

-- One row while the passcode is on; turning it off deletes the row (the audit trail keeps the
-- history). The hash is Argon2id over an HMAC of the passcode with the server's OTP key, so a
-- copy of the database alone cannot be brute-forced over the 10^4 space.
CREATE TABLE customer_passcodes (
  customer_id    uuid PRIMARY KEY REFERENCES customers (id),
  passcode_hash  text NOT NULL,
  changed_at     timestamptz NOT NULL DEFAULT now(),
  created_at     timestamptz NOT NULL DEFAULT now()
);
SELECT app_grant('customer_passcodes', 'SELECT, INSERT, UPDATE, DELETE');

-- Per-session lock state (customer sessions only use these).
ALTER TABLE sessions
  ADD COLUMN locked_at        timestamptz,
  ADD COLUMN unlock_failures  integer NOT NULL DEFAULT 0 CHECK (unlock_failures >= 0);

-- Settings.dc.html: what the customer wants to be told about and how the app looks. Read with
-- defaults when there is no row.
CREATE TABLE customer_preferences (
  customer_id          uuid PRIMARY KEY REFERENCES customers (id),
  notify_transactions  boolean NOT NULL DEFAULT true,
  notify_price_alerts  boolean NOT NULL DEFAULT true,
  notify_news          boolean NOT NULL DEFAULT true,
  hide_balances        boolean NOT NULL DEFAULT false,
  buy_unit             text NOT NULL DEFAULT 'TOMAN' CHECK (buy_unit IN ('TOMAN', 'GRAM')),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
SELECT app_grant('customer_preferences', 'SELECT, INSERT, UPDATE');

-- The SMS step-up now also guards the passcode.
ALTER TABLE customer_step_up_challenges DROP CONSTRAINT customer_step_up_challenges_purpose_check;
ALTER TABLE customer_step_up_challenges
  ADD CONSTRAINT customer_step_up_challenges_purpose_check CHECK (purpose IN ('WITHDRAWAL', 'PASSCODE'));

INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  -- Minutes without a request before a session with the passcode on is locked.
  ('security.passcode_relock_minutes', '5', 'integer', false),
  -- Wrong passcodes in a row before that session is signed out.
  ('security.passcode_max_attempts',   '5', 'integer', false);
