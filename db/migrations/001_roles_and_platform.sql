-- 001_roles_and_platform.sql
-- Database roles + Layer-1 platform tables (identity, audit, settings, approvals,
-- idempotency, outbox, instruments) and the staff role/permission seed (brief §13).
--
-- DATABASE ROLES
--   sharghi_migrator  owns DDL; production migrations run as this role.
--   sharghi_app       least-privilege DML role used by the API and worker.
-- Both are created NOLOGIN here (no secrets in the repo). Operators enable login and set
-- a password out-of-band:  ALTER ROLE sharghi_app LOGIN PASSWORD '...';
-- If the migrating user lacks CREATEROLE the roles are skipped with a NOTICE and every
-- grant below becomes a no-op. Local development uses the `sharghi` superuser for
-- everything (docker-compose POSTGRES_USER) and therefore does not exercise the grants;
-- the append-only TRIGGERS still apply to every role.
--
-- Requires PostgreSQL 18 (built-in uuidv7(), sha256()).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sharghi_migrator') THEN
    BEGIN
      CREATE ROLE sharghi_migrator NOLOGIN;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'cannot create role sharghi_migrator (no CREATEROLE); continuing without it';
    END;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sharghi_app') THEN
    BEGIN
      CREATE ROLE sharghi_app NOLOGIN;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'cannot create role sharghi_app (no CREATEROLE); continuing without it';
    END;
  END IF;
END $$;

-- Grant helper used by every migration: a no-op when the app role does not exist.
CREATE OR REPLACE FUNCTION app_grant(target regclass, privileges text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sharghi_app') THEN
    EXECUTE format('GRANT %s ON %s TO sharghi_app', privileges, target);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sharghi_app') THEN
    GRANT USAGE ON SCHEMA public TO sharghi_app;
  END IF;
END $$;

-- Shared trigger: reject UPDATE/DELETE/TRUNCATE for every role (append-only tables).
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is forbidden: table is append-only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

-- ---------------------------------------------------------------------------
-- Roles and permissions (staff)
-- ---------------------------------------------------------------------------
CREATE TABLE roles (
  id        smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code      text NOT NULL UNIQUE,
  name_fa   text NOT NULL
);

CREATE TABLE permissions (
  code        text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE role_permissions (
  role_id         smallint NOT NULL REFERENCES roles (id),
  permission_code text NOT NULL REFERENCES permissions (code),
  PRIMARY KEY (role_id, permission_code)
);

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  mobile_e164   text NOT NULL UNIQUE CHECK (mobile_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  status        text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RESTRICTED', 'BLOCKED')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff_users (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  username            text NOT NULL CHECK (username = lower(username) AND length(username) BETWEEN 3 AND 64),
  password_hash       text NOT NULL,
  display_name        text NOT NULL,
  role_id             smallint NOT NULL REFERENCES roles (id),
  totp_secret_enc     text,
  totp_enabled        boolean NOT NULL DEFAULT false,
  status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISABLED')),
  failed_login_count  integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX staff_users_username_key ON staff_users (username);

CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  actor_type      text NOT NULL CHECK (actor_type IN ('customer', 'staff')),
  actor_id        uuid NOT NULL,
  token_hash      text NOT NULL UNIQUE,
  device_binding  text,
  ip              inet,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  rotated_from    uuid REFERENCES sessions (id),
  revoked_at      timestamptz
);
CREATE INDEX sessions_actor_idx ON sessions (actor_type, actor_id);

CREATE TABLE customer_otp_challenges (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  mobile_e164   text NOT NULL,
  code_hash     text NOT NULL,
  expires_at    timestamptz NOT NULL,
  attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at   timestamptz,
  ip            inet,
  device_id     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_otp_mobile_idx ON customer_otp_challenges (mobile_e164, created_at DESC);

CREATE TABLE staff_ip_allowlist (
  id       uuid PRIMARY KEY DEFAULT uuidv7(),
  cidr     cidr NOT NULL,
  label    text NOT NULL,
  enabled  boolean NOT NULL DEFAULT true
);

-- ---------------------------------------------------------------------------
-- Audit (append-only, hash-chained)
--   The chain is computed INSIDE the database under an advisory lock so concurrent
--   writers produce one linear chain and application code cannot forge links.
--   seq is assigned in the trigger (gapless, in commit-serialised order).
-- ---------------------------------------------------------------------------
CREATE TABLE audit_events (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  seq          bigint NOT NULL UNIQUE,
  prev_hash    text NOT NULL,
  row_hash     text NOT NULL,
  actor_type   text NOT NULL CHECK (actor_type IN ('customer', 'staff', 'system', 'anonymous')),
  actor_id     uuid,
  action       text NOT NULL,
  entity_type  text,
  entity_id    text,
  before_json  jsonb,
  after_json   jsonb,
  ip           inet,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_actor_idx ON audit_events (actor_type, actor_id, seq DESC);
CREATE INDEX audit_events_entity_idx ON audit_events (entity_type, entity_id, seq DESC);

CREATE OR REPLACE FUNCTION audit_compute_hash(e audit_events) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT encode(
    sha256(convert_to(
      jsonb_build_array(
        e.prev_hash,
        e.seq,
        e.actor_type,
        e.actor_id,
        e.action,
        e.entity_type,
        e.entity_id,
        e.before_json,
        e.after_json,
        host(e.ip),
        e.user_agent,
        floor(extract(epoch FROM e.created_at) * 1000000)::bigint
      )::text, 'UTF8')),
    'hex')
$$;

CREATE OR REPLACE FUNCTION audit_events_chain() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  last_seq  bigint;
  last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(7267002);
  SELECT seq, row_hash INTO last_seq, last_hash FROM audit_events ORDER BY seq DESC LIMIT 1;
  NEW.seq       := COALESCE(last_seq, 0) + 1;
  NEW.prev_hash := COALESCE(last_hash, repeat('0', 64));
  NEW.row_hash  := audit_compute_hash(NEW);
  RETURN NEW;
END $$;

CREATE TRIGGER audit_events_chain_biu BEFORE INSERT ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_chain();
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Returns the seq of the first row that breaks the chain, or NULL when the chain is intact.
CREATE OR REPLACE FUNCTION audit_verify_chain() RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r          audit_events;
  expect_seq bigint := 1;
  expect_prev text := repeat('0', 64);
BEGIN
  FOR r IN SELECT * FROM audit_events ORDER BY seq LOOP
    IF r.seq <> expect_seq OR r.prev_hash <> expect_prev OR r.row_hash <> audit_compute_hash(r) THEN
      RETURN r.seq;
    END IF;
    expect_seq := r.seq + 1;
    expect_prev := r.row_hash;
  END LOOP;
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- Settings (versioned, append-only). Current value = latest effective_from <= now().
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  key                  text NOT NULL,
  value_json           jsonb NOT NULL,
  value_type           text NOT NULL CHECK (value_type IN ('integer', 'boolean', 'string', 'json')),
  affects_money        boolean NOT NULL DEFAULT false,
  effective_from       timestamptz NOT NULL DEFAULT now(),
  created_by           uuid REFERENCES staff_users (id),
  approval_request_id  uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, effective_from)
);
CREATE INDEX settings_key_effective_idx ON settings (key, effective_from DESC);
CREATE TRIGGER settings_no_update BEFORE UPDATE OR DELETE ON settings
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER settings_no_truncate BEFORE TRUNCATE ON settings
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Approvals (maker-checker)
-- ---------------------------------------------------------------------------
CREATE TABLE approval_requests (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  type          text NOT NULL,
  state         text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'APPROVED', 'REJECTED')),
  payload_json  jsonb NOT NULL,
  maker_id      uuid NOT NULL REFERENCES staff_users (id),
  checker_id    uuid REFERENCES staff_users (id),
  outcome       text,
  version       integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz,
  CONSTRAINT approval_pending_or_decided CHECK (
    (state = 'PENDING' AND checker_id IS NULL AND decided_at IS NULL)
    OR
    (state IN ('APPROVED', 'REJECTED') AND checker_id IS NOT NULL AND decided_at IS NOT NULL)
  ),
  -- maker-checker: a decided request can never have maker = checker
  CONSTRAINT approval_maker_not_checker CHECK (
    state = 'PENDING' OR maker_id IS DISTINCT FROM checker_id
  )
);
CREATE INDEX approval_requests_state_idx ON approval_requests (state, created_at DESC);

-- Decided requests are terminal.
CREATE OR REPLACE FUNCTION approval_requests_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'approval_requests rows cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state <> 'PENDING' THEN
    RAISE EXCEPTION 'approval request % is already %', OLD.id, OLD.state
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.maker_id <> OLD.maker_id OR NEW.type <> OLD.type OR NEW.payload_json <> OLD.payload_json THEN
    RAISE EXCEPTION 'approval request command and maker are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approval_requests_guard_bud BEFORE UPDATE OR DELETE ON approval_requests
  FOR EACH ROW EXECUTE FUNCTION approval_requests_guard();

-- ---------------------------------------------------------------------------
-- Idempotency + outbox
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys (
  key              uuid NOT NULL,
  actor_type       text NOT NULL CHECK (actor_type IN ('customer', 'staff', 'anonymous', 'system')),
  actor_id         uuid NOT NULL,
  endpoint         text NOT NULL,
  request_hash     text NOT NULL,
  response_status  integer,
  response_body    jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_type, actor_id, key)
);

CREATE TABLE outbox_events (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  type            text NOT NULL,
  aggregate_type  text,
  aggregate_id    text,
  payload_json    jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  available_at    timestamptz NOT NULL DEFAULT now(),
  published_at    timestamptz,
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text
);
CREATE INDEX outbox_events_unpublished_idx ON outbox_events (available_at) WHERE published_at IS NULL;

-- ---------------------------------------------------------------------------
-- Instruments (rows seeded in 003)
-- ---------------------------------------------------------------------------
CREATE TABLE instruments (
  code              text PRIMARY KEY CHECK (code IN ('GOLD_750', 'EMAMI_COIN')),
  unit              text NOT NULL CHECK (unit IN ('XAU750_MG', 'EMAMI_PC')),
  name_fa           text NOT NULL,
  price_step_toman  bigint NOT NULL CHECK (price_step_toman > 0),
  min_order         bigint NOT NULL CHECK (min_order > 0),
  enabled           boolean NOT NULL DEFAULT true
);

-- ---------------------------------------------------------------------------
-- Seed: roles and permission matrix (brief §13). Confirm with the owner (OPEN P1-1).
-- ---------------------------------------------------------------------------
INSERT INTO roles (code, name_fa) VALUES
  ('GENERAL_MANAGER', 'مدیر کل'),
  ('DESK',            'میز معاملات'),
  ('FINANCE',         'مالی'),
  ('TREASURY',        'خزانه‌داری'),
  ('SUPPORT',         'پشتیبانی'),
  ('COMPLIANCE',      'انطباق');

INSERT INTO permissions (code, description) VALUES
  ('view_dashboard_reports',      'View dashboard and reports'),
  ('decide_orders',               'Decide on orders'),
  ('approve_out_of_tolerance',    'Approve outside price tolerance'),
  ('submit_price_fee_changes',    'Submit price and fee changes'),
  ('second_approval_money_price', 'Second approval of money and price'),
  ('approve_deposits',            'Approve deposits'),
  ('pay_withdrawals',             'Pay withdrawals'),
  ('trade_counterparties',        'Trade with counterparties'),
  ('open_safe',                   'Open the safe'),
  ('manage_block_customers',      'Manage and block customers'),
  ('kyc_review',                  'KYC review'),
  ('answer_tickets',              'Answer tickets'),
  ('settings_staff',              'Settings and staff');

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, m.permission_code
FROM (VALUES
  ('GENERAL_MANAGER', 'view_dashboard_reports'),
  ('DESK',            'view_dashboard_reports'),
  ('FINANCE',         'view_dashboard_reports'),
  ('TREASURY',        'view_dashboard_reports'),
  ('SUPPORT',         'view_dashboard_reports'),
  ('COMPLIANCE',      'view_dashboard_reports'),

  ('GENERAL_MANAGER', 'decide_orders'),
  ('DESK',            'decide_orders'),

  ('GENERAL_MANAGER', 'approve_out_of_tolerance'),

  ('GENERAL_MANAGER', 'submit_price_fee_changes'),
  ('DESK',            'submit_price_fee_changes'),

  ('GENERAL_MANAGER', 'second_approval_money_price'),
  ('FINANCE',         'second_approval_money_price'),

  ('GENERAL_MANAGER', 'approve_deposits'),
  ('FINANCE',         'approve_deposits'),

  ('FINANCE',         'pay_withdrawals'),

  ('GENERAL_MANAGER', 'trade_counterparties'),
  ('DESK',            'trade_counterparties'),
  ('TREASURY',        'trade_counterparties'),

  ('TREASURY',        'open_safe'),

  ('GENERAL_MANAGER', 'manage_block_customers'),
  ('COMPLIANCE',      'manage_block_customers'),

  ('GENERAL_MANAGER', 'kyc_review'),
  ('SUPPORT',         'kyc_review'),
  ('COMPLIANCE',      'kyc_review'),

  ('GENERAL_MANAGER', 'answer_tickets'),
  ('SUPPORT',         'answer_tickets'),

  ('GENERAL_MANAGER', 'settings_staff')
) AS m (role_code, permission_code)
JOIN roles r ON r.code = m.role_code;

-- ---------------------------------------------------------------------------
-- Grants for the application role (no-ops when the role does not exist)
-- ---------------------------------------------------------------------------
SELECT app_grant('roles', 'SELECT');
SELECT app_grant('permissions', 'SELECT');
SELECT app_grant('role_permissions', 'SELECT');
SELECT app_grant('customers', 'SELECT, INSERT, UPDATE');
SELECT app_grant('staff_users', 'SELECT, INSERT, UPDATE');
SELECT app_grant('sessions', 'SELECT, INSERT, UPDATE, DELETE');
SELECT app_grant('customer_otp_challenges', 'SELECT, INSERT, UPDATE, DELETE');
SELECT app_grant('staff_ip_allowlist', 'SELECT, INSERT, UPDATE, DELETE');
SELECT app_grant('audit_events', 'SELECT, INSERT');
SELECT app_grant('settings', 'SELECT, INSERT');
SELECT app_grant('approval_requests', 'SELECT, INSERT, UPDATE');
SELECT app_grant('idempotency_keys', 'SELECT, INSERT, UPDATE, DELETE');
SELECT app_grant('outbox_events', 'SELECT, INSERT, UPDATE, DELETE');
SELECT app_grant('instruments', 'SELECT, UPDATE');
