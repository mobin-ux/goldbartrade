-- 039_two_person_switch.sql — the owner's requests of 2026-12-24. Forward-only.
--
-- 1. The general manager may switch the two-person rule off (P1-15). Until now the database itself
--    refused a decision by the maker with a CHECK on every table. A CHECK cannot read a setting, so
--    each becomes a trigger that refuses the same rows unless the rule is off at that moment.
-- 2. A customer's wallet can be adjusted by hand (P6-65): an approved request, one journal, one row.
-- 3. A receipt can be approved without a bank record (P6-66), always with the name of who did.

-- ---------------------------------------------------------------------------
-- 1. The two-person rule
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('approvals.two_person_required', 'true', 'boolean', true);

-- Anything but an explicit `false` keeps the rule on, a missing row included.
CREATE FUNCTION two_person_required() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT s.value_json IS DISTINCT FROM 'false'::jsonb
      FROM settings s
     WHERE s.key = 'approvals.two_person_required' AND s.effective_from <= now()
     ORDER BY s.effective_from DESC
     LIMIT 1), true)
$$;

-- Arguments: the two person columns, then the rule's name (kept from the CHECK it replaces). Only the
-- write that puts the same person in both is judged, so a row decided by one person while the rule was
-- off can still move on after it is switched back on.
CREATE FUNCTION enforce_two_person() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  first_person  text := to_jsonb(NEW) ->> TG_ARGV[0];
  second_person text := to_jsonb(NEW) ->> TG_ARGV[1];
BEGIN
  IF second_person IS NULL OR first_person IS DISTINCT FROM second_person THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) ->> TG_ARGV[0] = first_person AND to_jsonb(OLD) ->> TG_ARGV[1] = second_person THEN
    RETURN NEW;
  END IF;
  IF two_person_required() THEN
    RAISE EXCEPTION '%: two different people are required', TG_ARGV[2]
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_ARGV[2], TABLE = TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE approval_requests   DROP CONSTRAINT approval_maker_not_checker;
ALTER TABLE manual_prices       DROP CONSTRAINT manual_price_maker_not_checker;
ALTER TABLE deposits            DROP CONSTRAINT deposits_two_person;
ALTER TABLE withdrawals         DROP CONSTRAINT withdrawals_two_person;
ALTER TABLE safe_access_log     DROP CONSTRAINT safe_access_dual_control;
ALTER TABLE vault_counts        DROP CONSTRAINT vault_counts_dual_control;
ALTER TABLE hedge_trades        DROP CONSTRAINT hedge_trades_cancel_dual;
ALTER TABLE treasury_transfers  DROP CONSTRAINT treasury_transfers_maker_checker;
ALTER TABLE expenses            DROP CONSTRAINT expenses_maker_checker;
ALTER TABLE capital_movements   DROP CONSTRAINT capital_movements_maker_checker;
ALTER TABLE correcting_journals DROP CONSTRAINT correcting_journals_maker_checker;

CREATE TRIGGER approval_requests_two_person BEFORE INSERT OR UPDATE ON approval_requests
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('maker_id', 'checker_id', 'approval_maker_not_checker');
CREATE TRIGGER manual_prices_two_person BEFORE INSERT OR UPDATE ON manual_prices
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('created_by', 'approved_by', 'manual_price_maker_not_checker');
CREATE TRIGGER deposits_two_person BEFORE INSERT OR UPDATE ON deposits
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('first_approved_by', 'approved_by', 'deposits_two_person');
CREATE TRIGGER withdrawals_two_person BEFORE INSERT OR UPDATE ON withdrawals
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('first_approved_by', 'paid_by', 'withdrawals_two_person');
CREATE TRIGGER safe_access_log_two_person BEFORE INSERT OR UPDATE ON safe_access_log
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('opener_id', 'confirmer_id', 'safe_access_dual_control');
CREATE TRIGGER vault_counts_two_person BEFORE INSERT OR UPDATE ON vault_counts
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('starter_id', 'confirmer_id', 'vault_counts_dual_control');
CREATE TRIGGER hedge_trades_two_person BEFORE INSERT OR UPDATE ON hedge_trades
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('created_by', 'cancelled_by', 'hedge_trades_cancel_dual');
CREATE TRIGGER treasury_transfers_two_person BEFORE INSERT OR UPDATE ON treasury_transfers
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('requested_by', 'approved_by', 'treasury_transfers_maker_checker');
CREATE TRIGGER expenses_two_person BEFORE INSERT ON expenses
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('requested_by', 'approved_by', 'expenses_maker_checker');
CREATE TRIGGER capital_movements_two_person BEFORE INSERT ON capital_movements
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('requested_by', 'approved_by', 'capital_movements_maker_checker');
CREATE TRIGGER correcting_journals_two_person BEFORE INSERT ON correcting_journals
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('requested_by', 'approved_by', 'correcting_journals_maker_checker');

-- ---------------------------------------------------------------------------
-- 2. Wallet adjustments
--    Rial : Dr customer_adjustments / Cr customer available   (a credit; a debit is the reverse)
--    metal: Dr trading_position_*   / Cr customer available   (the company's own metal pays for it)
-- ---------------------------------------------------------------------------
ALTER TABLE ledger_accounts DROP CONSTRAINT ledger_accounts_kind_ck;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_accounts_kind_ck CHECK (
  (owner_type = 'customer' AND (kind, unit) IN (
    ('available', 'IRR'), ('reserved_order', 'IRR'), ('reserved_withdrawal', 'IRR'),
    ('available', 'XAU750_MG'), ('reserved_order', 'XAU750_MG'), ('reserved_delivery', 'XAU750_MG'),
    ('available', 'EMAMI_PC'), ('reserved_order', 'EMAMI_PC'), ('reserved_delivery', 'EMAMI_PC')
  ))
  OR
  (owner_type = 'company' AND kind IN (
    'customer_funds_bank', 'operating_bank', 'vault_gold', 'vault_coin',
    'trading_position_irr', 'trading_position_xau', 'trading_position_emami',
    'fee_revenue', 'delivery_fee_revenue', 'trading_result',
    'counterparty_cash_receivable', 'counterparty_cash_payable',
    'counterparty_gold_receivable', 'counterparty_gold_payable',
    'expenses', 'capital', 'suspense', 'rounding', 'customer_adjustments'
  ))
);
-- What the company gave customers by hand, less what it took back. Its own account, so it never hides
-- inside income, expenses or capital (P6-65).
INSERT INTO ledger_accounts (owner_type, owner_id, kind, unit, normal_side, can_go_negative) VALUES
  ('company', NULL, 'customer_adjustments', 'IRR', 'debit', true);

CREATE TABLE wallet_adjustments (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id          uuid NOT NULL REFERENCES customers (id),
  unit                 text NOT NULL CHECK (unit IN ('IRR', 'XAU750_MG', 'EMAMI_PC')),
  direction            text NOT NULL CHECK (direction IN ('CREDIT', 'DEBIT')),
  amount               bigint NOT NULL CHECK (amount > 0),
  reason               text NOT NULL CHECK (length(reason) BETWEEN 3 AND 500),
  journal_id           uuid NOT NULL UNIQUE REFERENCES ledger_journals (id),
  approval_request_id  uuid NOT NULL UNIQUE REFERENCES approval_requests (id),
  requested_by         uuid NOT NULL REFERENCES staff_users (id),
  approved_by          uuid NOT NULL REFERENCES staff_users (id),
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_adjustments_customer_idx ON wallet_adjustments (customer_id, created_at DESC);
CREATE TRIGGER wallet_adjustments_no_mutation BEFORE UPDATE OR DELETE ON wallet_adjustments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER wallet_adjustments_no_truncate BEFORE TRUNCATE ON wallet_adjustments
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER wallet_adjustments_two_person BEFORE INSERT ON wallet_adjustments
  FOR EACH ROW EXECUTE FUNCTION enforce_two_person('requested_by', 'approved_by', 'wallet_adjustments_maker_checker');
SELECT app_grant('wallet_adjustments', 'SELECT, INSERT');

-- ---------------------------------------------------------------------------
-- 3. Receipts approved without a bank record
-- ---------------------------------------------------------------------------
ALTER TABLE deposits
  ADD COLUMN bank_waived_by uuid REFERENCES staff_users (id),
  DROP CONSTRAINT deposits_statement_check_check,
  ADD CONSTRAINT deposits_statement_check_check CHECK (statement_check IN ('PENDING', 'MATCHED', 'AMOUNT_MISMATCH', 'WAIVED')),
  ADD CONSTRAINT deposits_waived_shape CHECK ((statement_check = 'WAIVED') = (bank_waived_by IS NOT NULL)),
  DROP CONSTRAINT deposits_approved_ck,
  ADD CONSTRAINT deposits_approved_ck CHECK (
    state <> 'APPROVED' OR (journal_id IS NOT NULL AND card_check = 'PASS' AND approved_by IS NOT NULL
                             AND (statement_check = 'WAIVED' OR (statement_check = 'MATCHED' AND statement_row_id IS NOT NULL))));

-- As in 036, plus: a waived receipt has no bank line to judge while it is approved. When the bank later
-- shows the payment, reconciliation links that line to it, once, and only for exactly this amount.
CREATE OR REPLACE FUNCTION deposits_bank_line_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  line record;
BEGIN
  IF OLD.bank_line_by IS NOT NULL AND NEW.bank_line_by IS DISTINCT FROM OLD.bank_line_by THEN
    RAISE EXCEPTION 'deposit %: bank_line_by is already set', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.bank_waived_by IS NOT NULL AND NEW.bank_waived_by IS DISTINCT FROM OLD.bank_waived_by THEN
    RAISE EXCEPTION 'deposit %: bank_waived_by is already set', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.statement_check <> 'WAIVED' AND NEW.state IN ('FIRST_APPROVED', 'APPROVED') AND NEW.state <> OLD.state)
     OR (NEW.statement_check = 'WAIVED' AND NEW.statement_row_id IS NOT NULL AND NEW.statement_row_id IS DISTINCT FROM OLD.statement_row_id) THEN
    SELECT r.amount_irr, r.direction, r.matched_deposit_id
      INTO line FROM bank_statement_rows r WHERE r.id = NEW.statement_row_id;
    IF NOT FOUND OR line.matched_deposit_id IS DISTINCT FROM NEW.id OR line.amount_irr <> NEW.amount_irr OR line.direction <> 'CREDIT' THEN
      RAISE EXCEPTION 'deposit %: no bank line of this amount is linked', NEW.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
