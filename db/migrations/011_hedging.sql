-- 011_hedging.sql
-- Phase 4 slice 3: hedge trades with a cash leg and a gold leg (docs/specs/PHASE_4_PLAN.md §1.3,
-- §2, P4-5, P4-9).
--
-- Ledger shape (all journals in the money transaction, company accounts only):
--   open  BUY : Dr counterparty_gold_receivable Q / Cr trading_position_<metal> Q
--               Dr trading_position_irr T        / Cr counterparty_cash_payable T
--   open  SELL: Dr trading_position_<metal> Q    / Cr counterparty_gold_payable Q
--               Dr counterparty_cash_receivable T / Cr trading_position_irr T
--   cash  PAY : Dr counterparty_cash_payable T    / Cr operating_bank T
--   cash  RECV: Dr operating_bank T               / Cr counterparty_cash_receivable T
--   gold  RECV: Dr vault R / Cr counterparty_gold_receivable Q, difference R − Q to the position
--   gold  DLVR: Dr counterparty_gold_payable Q / Cr vault S, difference S − Q to the position
-- A difference beyond the counterparty's weight tolerance puts the gold leg in DISCREPANCY and
-- opens an ASSAY_DIFF reconciliation item (settled in Rial with second approval in slice 6).

-- ---------------------------------------------------------------------------
-- Company accounts (kinds already allowed by 002_ledger.sql, not seeded until now)
-- ---------------------------------------------------------------------------
INSERT INTO ledger_accounts (owner_type, owner_id, kind, unit, normal_side, can_go_negative) VALUES
  ('company', NULL, 'counterparty_cash_receivable', 'IRR',       'debit',  false),
  ('company', NULL, 'counterparty_cash_payable',    'IRR',       'credit', false),
  ('company', NULL, 'counterparty_gold_receivable', 'XAU750_MG', 'debit',  false),
  ('company', NULL, 'counterparty_gold_receivable', 'EMAMI_PC',  'debit',  false),
  ('company', NULL, 'counterparty_gold_payable',    'XAU750_MG', 'credit', false),
  ('company', NULL, 'counterparty_gold_payable',    'EMAMI_PC',  'credit', false)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Hedge trades. Codes share the `H` counter with in-transit pieces so an H- code is unique.
-- ---------------------------------------------------------------------------
CREATE TABLE hedge_trades (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  human_code        text NOT NULL UNIQUE CHECK (human_code ~ '^H-[0-9]{4,}$'),
  counterparty_id   uuid NOT NULL REFERENCES counterparties (id),
  side              text NOT NULL CHECK (side IN ('BUY', 'SELL')),
  instrument_code   text NOT NULL REFERENCES instruments (code),
  unit              text NOT NULL CHECK (unit IN ('XAU750_MG', 'EMAMI_PC')),
  quantity          bigint NOT NULL CHECK (quantity > 0),
  price_toman       bigint NOT NULL CHECK (price_toman > 0),
  fee_ppm           bigint NOT NULL CHECK (fee_ppm >= 0 AND fee_ppm < 1000000),
  notional_irr      bigint NOT NULL CHECK (notional_irr > 0),
  fee_irr           bigint NOT NULL CHECK (fee_irr >= 0),
  -- cash leg amount: BUY notional + fee (we pay), SELL notional − fee (we receive)
  total_irr         bigint NOT NULL CHECK (total_irr > 0),
  -- P4-5: required while the trade has no allocation to a customer order
  purpose_code      text CHECK (purpose_code IN ('BAND_REBALANCE', 'B2B_FILL', 'COIN_REBALANCE', 'OTHER')),
  state             text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'SETTLED', 'CANCELLED', 'DISCREPANCY')),
  settlement_due_at timestamptz NOT NULL,
  note              text CHECK (note IS NULL OR length(note) <= 500),
  open_journal_id   uuid NOT NULL REFERENCES ledger_journals (id),
  cancel_journal_id uuid REFERENCES ledger_journals (id),
  created_by        uuid NOT NULL REFERENCES staff_users (id),
  cancelled_by      uuid REFERENCES staff_users (id),
  settled_at        timestamptz,
  cancelled_at      timestamptz,
  version           integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hedge_trades_unit CHECK (
    (instrument_code = 'GOLD_750' AND unit = 'XAU750_MG') OR (instrument_code = 'EMAMI_COIN' AND unit = 'EMAMI_PC')),
  CONSTRAINT hedge_trades_cancel_shape CHECK (
    state <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND cancel_journal_id IS NOT NULL)),
  CONSTRAINT hedge_trades_cancel_dual CHECK (cancelled_by IS NULL OR cancelled_by <> created_by),
  CONSTRAINT hedge_trades_settled_shape CHECK (state <> 'SETTLED' OR settled_at IS NOT NULL)
);
CREATE INDEX hedge_trades_cp_idx ON hedge_trades (counterparty_id, created_at DESC);
CREATE INDEX hedge_trades_open_idx ON hedge_trades (state, created_at) WHERE state IN ('OPEN', 'DISCREPANCY');

CREATE OR REPLACE FUNCTION hedge_trades_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'purpose_code', 'cancel_journal_id', 'cancelled_by', 'settled_at', 'cancelled_at', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hedge trades cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state IN ('SETTLED', 'CANCELLED') THEN
    RAISE EXCEPTION 'hedge trade % is final (%)', OLD.human_code, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'hedge trade % terms are immutable', OLD.human_code USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.state <> OLD.state AND (OLD.state, NEW.state) NOT IN (
       ('OPEN', 'SETTLED'), ('OPEN', 'DISCREPANCY'), ('OPEN', 'CANCELLED'), ('DISCREPANCY', 'SETTLED')) THEN
    RAISE EXCEPTION 'hedge trade % cannot move % -> %', OLD.human_code, OLD.state, NEW.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'hedge trade % version must increase by one', OLD.human_code USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hedge_trades_guard_bud BEFORE UPDATE OR DELETE ON hedge_trades
  FOR EACH ROW EXECUTE FUNCTION hedge_trades_guard();
CREATE TRIGGER hedge_trades_no_truncate BEFORE TRUNCATE ON hedge_trades
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Cash leg: PAY (company BUY) or RECEIVE (company SELL).
-- ---------------------------------------------------------------------------
CREATE TABLE hedge_cash_legs (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  hedge_trade_id  uuid NOT NULL UNIQUE REFERENCES hedge_trades (id),
  direction       text NOT NULL CHECK (direction IN ('PAY', 'RECEIVE')),
  state           text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'PAID', 'RECEIVED', 'CANCELLED')),
  amount_irr      bigint NOT NULL CHECK (amount_irr > 0),
  bank_reference  text CHECK (bank_reference IS NULL OR length(bank_reference) BETWEEN 1 AND 64),
  journal_id      uuid REFERENCES ledger_journals (id),
  settled_by      uuid REFERENCES staff_users (id),
  settled_at      timestamptz,
  version         integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hedge_cash_legs_direction CHECK (
    (state <> 'PAID' OR direction = 'PAY') AND (state <> 'RECEIVED' OR direction = 'RECEIVE')),
  CONSTRAINT hedge_cash_legs_settled_shape CHECK (
    state NOT IN ('PAID', 'RECEIVED') OR (journal_id IS NOT NULL AND settled_by IS NOT NULL AND settled_at IS NOT NULL))
);

CREATE OR REPLACE FUNCTION hedge_cash_legs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'bank_reference', 'journal_id', 'settled_by', 'settled_at', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hedge cash legs cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state <> 'PENDING' THEN
    RAISE EXCEPTION 'hedge cash leg % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'hedge cash leg % amount is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'hedge cash leg % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hedge_cash_legs_guard_bud BEFORE UPDATE OR DELETE ON hedge_cash_legs
  FOR EACH ROW EXECUTE FUNCTION hedge_cash_legs_guard();
CREATE TRIGGER hedge_cash_legs_no_truncate BEFORE TRUNCATE ON hedge_cash_legs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Gold leg: RECEIVE (company BUY → new FREE pieces) or DELIVER (company SELL → pieces leave).
-- ---------------------------------------------------------------------------
CREATE TABLE hedge_gold_legs (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  hedge_trade_id   uuid NOT NULL UNIQUE REFERENCES hedge_trades (id),
  direction        text NOT NULL CHECK (direction IN ('RECEIVE', 'DELIVER')),
  state            text NOT NULL DEFAULT 'PENDING_DELIVERY'
                   CHECK (state IN ('PENDING_DELIVERY', 'DELIVERED', 'DISCREPANCY', 'DISCREPANCY_SETTLED', 'CANCELLED')),
  unit             text NOT NULL CHECK (unit IN ('XAU750_MG', 'EMAMI_PC')),
  expected_qty     bigint NOT NULL CHECK (expected_qty > 0),
  actual_qty       bigint CHECK (actual_qty IS NULL OR actual_qty > 0),
  -- signed actual − expected; zero when exact
  discrepancy_qty  bigint,
  tolerance_qty    bigint CHECK (tolerance_qty IS NULL OR tolerance_qty >= 0),
  piece_ids        jsonb,
  safe_session_id  uuid REFERENCES safe_access_log (id),
  journal_id       uuid REFERENCES ledger_journals (id),
  delivered_by     uuid REFERENCES staff_users (id),
  delivered_at     timestamptz,
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hedge_gold_legs_delivered_shape CHECK (
    state IN ('PENDING_DELIVERY', 'CANCELLED') OR (
      actual_qty IS NOT NULL AND discrepancy_qty = actual_qty - expected_qty AND tolerance_qty IS NOT NULL
      AND piece_ids IS NOT NULL AND journal_id IS NOT NULL AND delivered_by IS NOT NULL AND delivered_at IS NOT NULL)),
  CONSTRAINT hedge_gold_legs_discrepancy CHECK (
    state NOT IN ('DISCREPANCY', 'DISCREPANCY_SETTLED') OR abs(discrepancy_qty) > tolerance_qty)
);

CREATE OR REPLACE FUNCTION hedge_gold_legs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'actual_qty', 'discrepancy_qty', 'tolerance_qty', 'piece_ids', 'safe_session_id',
                                   'journal_id', 'delivered_by', 'delivered_at', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hedge gold legs cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state IN ('DELIVERED', 'DISCREPANCY_SETTLED', 'CANCELLED') THEN
    RAISE EXCEPTION 'hedge gold leg % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'hedge gold leg % expectation is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state = 'DISCREPANCY' AND (
       NEW.actual_qty IS DISTINCT FROM OLD.actual_qty OR NEW.discrepancy_qty IS DISTINCT FROM OLD.discrepancy_qty
       OR NEW.piece_ids IS DISTINCT FROM OLD.piece_ids OR NEW.journal_id IS DISTINCT FROM OLD.journal_id) THEN
    RAISE EXCEPTION 'hedge gold leg % delivery is frozen', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.state <> OLD.state AND (OLD.state, NEW.state) NOT IN (
       ('PENDING_DELIVERY', 'DELIVERED'), ('PENDING_DELIVERY', 'DISCREPANCY'), ('PENDING_DELIVERY', 'CANCELLED'),
       ('DISCREPANCY', 'DISCREPANCY_SETTLED')) THEN
    RAISE EXCEPTION 'hedge gold leg % cannot move % -> %', OLD.id, OLD.state, NEW.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'hedge gold leg % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hedge_gold_legs_guard_bud BEFORE UPDATE OR DELETE ON hedge_gold_legs
  FOR EACH ROW EXECUTE FUNCTION hedge_gold_legs_guard();
CREATE TRIGGER hedge_gold_legs_no_truncate BEFORE TRUNCATE ON hedge_gold_legs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Pieces received on a hedge gold leg point back at it.
ALTER TABLE inventory_pieces
  ADD CONSTRAINT inventory_pieces_source_hedge_leg_fk FOREIGN KEY (source_hedge_leg_id) REFERENCES hedge_gold_legs (id);
CREATE INDEX inventory_pieces_source_hedge_leg_idx ON inventory_pieces (source_hedge_leg_id) WHERE source_hedge_leg_id IS NOT NULL;

-- Coin target and band for the hedging screen (plan §1.3; design sample «۱۰ ± ۵ عدد»).
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('treasury.coin_target', '{"targetCoins": 10, "bandCoins": 5}', 'json', true);

SELECT app_grant('hedge_trades', 'SELECT, INSERT, UPDATE');
SELECT app_grant('hedge_cash_legs', 'SELECT, INSERT, UPDATE');
SELECT app_grant('hedge_gold_legs', 'SELECT, INSERT, UPDATE');
