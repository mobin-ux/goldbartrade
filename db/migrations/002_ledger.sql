-- 002_ledger.sql
-- Double-entry ledger in three units (brief §7).
--
-- Balance convention
--   Every account has a normal_side (debit | credit). Its stored balance is
--   (sum of entries on the normal side) - (sum of entries on the other side).
--   * customer accounts           : credit-normal (a balance is what the company owes the customer)
--   * bank / vault accounts       : debit-normal  (assets)
--   * trading_position_* accounts : credit-normal signed positions (credit = company receives
--                                   the unit, debit = company gives it); may go negative
--   * revenue / result / capital  : credit-normal
--   Balances live in ledger_account_balances and are maintained ONLY by a SECURITY DEFINER
--   trigger on ledger_entries, so they cannot diverge from the entries.
--
-- Enforced here, not only in code
--   * ledger_journals / ledger_entries are append-only for EVERY role (triggers).
--   * Entry unit must equal the account unit (composite FK).
--   * Each journal balances per unit at COMMIT (deferred constraint triggers).
--   * ledger_account_balances.balance >= 0 where the account cannot go negative.

CREATE TABLE ledger_accounts (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  owner_type       text NOT NULL CHECK (owner_type IN ('customer', 'company')),
  owner_id         uuid REFERENCES customers (id),
  kind             text NOT NULL,
  unit             text NOT NULL CHECK (unit IN ('IRR', 'XAU750_MG', 'EMAMI_PC')),
  normal_side      text NOT NULL CHECK (normal_side IN ('debit', 'credit')),
  can_go_negative  boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, unit),
  CONSTRAINT ledger_accounts_owner_ck CHECK (
    (owner_type = 'customer' AND owner_id IS NOT NULL)
    OR (owner_type = 'company' AND owner_id IS NULL)
  ),
  CONSTRAINT ledger_accounts_kind_ck CHECK (
    (owner_type = 'customer' AND (kind, unit) IN (
      ('available', 'IRR'),
      ('reserved_order', 'IRR'),
      ('reserved_withdrawal', 'IRR'),
      ('available', 'XAU750_MG'),
      ('reserved_order', 'XAU750_MG'),
      ('reserved_delivery', 'XAU750_MG'),
      ('available', 'EMAMI_PC'),
      ('reserved_order', 'EMAMI_PC'),
      ('reserved_delivery', 'EMAMI_PC')
    ))
    OR
    (owner_type = 'company' AND kind IN (
      'customer_funds_bank', 'operating_bank', 'vault_gold', 'vault_coin',
      'trading_position_irr', 'trading_position_xau', 'trading_position_emami',
      'fee_revenue', 'delivery_fee_revenue', 'trading_result',
      'counterparty_cash_receivable', 'counterparty_cash_payable',
      'counterparty_gold_receivable', 'counterparty_gold_payable',
      'expenses', 'capital', 'suspense', 'rounding'
    ))
  )
);
CREATE UNIQUE INDEX ledger_accounts_customer_uq ON ledger_accounts (owner_id, kind, unit)
  WHERE owner_type = 'customer';
CREATE UNIQUE INDEX ledger_accounts_company_uq ON ledger_accounts (kind, unit)
  WHERE owner_type = 'company';

CREATE TABLE ledger_account_balances (
  account_id       uuid PRIMARY KEY REFERENCES ledger_accounts (id),
  unit             text NOT NULL,
  balance          bigint NOT NULL DEFAULT 0,
  can_go_negative  boolean NOT NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_balance_non_negative CHECK (can_go_negative OR balance >= 0)
);

-- Accounts are immutable apart from nothing: no UPDATE of structural columns, no DELETE.
CREATE OR REPLACE FUNCTION ledger_accounts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ledger accounts cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.owner_type <> OLD.owner_type OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.kind <> OLD.kind OR NEW.unit <> OLD.unit OR NEW.normal_side <> OLD.normal_side
     OR NEW.can_go_negative <> OLD.can_go_negative THEN
    RAISE EXCEPTION 'ledger account % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_accounts_guard_bud BEFORE UPDATE OR DELETE ON ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION ledger_accounts_guard();

-- Every account gets its balance row at creation.
CREATE OR REPLACE FUNCTION ledger_accounts_create_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO ledger_account_balances (account_id, unit, balance, can_go_negative)
  VALUES (NEW.id, NEW.unit, 0, NEW.can_go_negative);
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_accounts_create_balance_ai AFTER INSERT ON ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION ledger_accounts_create_balance();

CREATE TABLE ledger_journals (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  human_number          bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  type                  text NOT NULL,
  idempotency_key       uuid NOT NULL UNIQUE,
  causation_type        text,
  causation_id          text,
  actor_type            text NOT NULL CHECK (actor_type IN ('customer', 'staff', 'system')),
  actor_id              uuid,
  reverses_journal_id   uuid REFERENCES ledger_journals (id),
  created_at            timestamptz NOT NULL DEFAULT now()
);
-- a journal can be reversed at most once
CREATE UNIQUE INDEX ledger_journals_reverses_uq ON ledger_journals (reverses_journal_id)
  WHERE reverses_journal_id IS NOT NULL;
CREATE INDEX ledger_journals_causation_idx ON ledger_journals (causation_type, causation_id);

CREATE TABLE ledger_entries (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  journal_id  uuid NOT NULL REFERENCES ledger_journals (id),
  account_id  uuid NOT NULL,
  unit        text NOT NULL,
  side        text NOT NULL CHECK (side IN ('debit', 'credit')),
  amount      bigint NOT NULL CHECK (amount > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, unit) REFERENCES ledger_accounts (id, unit)
);
CREATE INDEX ledger_entries_journal_idx ON ledger_entries (journal_id);
CREATE INDEX ledger_entries_account_idx ON ledger_entries (account_id, id);

-- Append-only for every role.
CREATE TRIGGER ledger_journals_no_mutation BEFORE UPDATE OR DELETE ON ledger_journals
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_journals_no_truncate BEFORE TRUNCATE ON ledger_journals
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_entries_no_mutation BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Balance maintenance (authoritative; the application only inserts entries).
CREATE OR REPLACE FUNCTION ledger_entries_apply_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  side_of_account text;
BEGIN
  SELECT normal_side INTO STRICT side_of_account FROM ledger_accounts WHERE id = NEW.account_id;
  UPDATE ledger_account_balances
     SET balance = balance + CASE WHEN NEW.side = side_of_account THEN NEW.amount ELSE -NEW.amount END,
         updated_at = now()
   WHERE account_id = NEW.account_id;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_entries_apply_balance_ai AFTER INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_entries_apply_balance();

-- Deferred (commit-time) balance check, per unit.
CREATE OR REPLACE FUNCTION ledger_assert_journal_balanced(jid uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
DECLARE
  bad_unit text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ledger_entries WHERE journal_id = jid) THEN
    RAISE EXCEPTION 'ledger_unbalanced_journal: journal % has no entries', jid;
  END IF;
  SELECT unit INTO bad_unit
    FROM ledger_entries
   WHERE journal_id = jid
   GROUP BY unit
  HAVING sum(CASE side WHEN 'debit' THEN amount ELSE -amount END) <> 0
   LIMIT 1;
  IF bad_unit IS NOT NULL THEN
    RAISE EXCEPTION 'ledger_unbalanced_journal: journal % does not balance in unit %', jid, bad_unit;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ledger_journal_balanced_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ledger_journals' THEN
    PERFORM ledger_assert_journal_balanced(NEW.id);
  ELSE
    PERFORM ledger_assert_journal_balanced(NEW.journal_id);
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER ledger_journals_balanced AFTER INSERT ON ledger_journals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_journal_balanced_check();
CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_journal_balanced_check();

-- Verification helpers (nightly reconciliation job / tests).
-- Rows returned = accounts whose cached balance differs from the sum of their entries.
CREATE OR REPLACE FUNCTION ledger_verify_balances()
RETURNS TABLE (account_id uuid, cached_balance bigint, computed_balance bigint)
LANGUAGE sql STABLE AS $$
  SELECT b.account_id, b.balance,
         COALESCE(SUM(CASE WHEN e.side = a.normal_side THEN e.amount ELSE -e.amount END), 0)::bigint
    FROM ledger_account_balances b
    JOIN ledger_accounts a ON a.id = b.account_id
    LEFT JOIN ledger_entries e ON e.account_id = b.account_id
   GROUP BY b.account_id, b.balance
  HAVING b.balance <> COALESCE(SUM(CASE WHEN e.side = a.normal_side THEN e.amount ELSE -e.amount END), 0)
$$;

-- Per-unit sum of all entries (debit positive, credit negative). Must be 0 for every unit.
CREATE OR REPLACE FUNCTION ledger_unit_sums() RETURNS TABLE (unit text, net bigint)
LANGUAGE sql STABLE AS $$
  SELECT unit, COALESCE(SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END), 0)::bigint
    FROM ledger_entries
   GROUP BY unit
$$;

-- ---------------------------------------------------------------------------
-- Seed: company chart of accounts
-- ---------------------------------------------------------------------------
INSERT INTO ledger_accounts (owner_type, owner_id, kind, unit, normal_side, can_go_negative) VALUES
  ('company', NULL, 'customer_funds_bank',    'IRR',       'debit',  false),
  ('company', NULL, 'operating_bank',         'IRR',       'debit',  false),
  ('company', NULL, 'vault_gold',             'XAU750_MG', 'debit',  false),
  ('company', NULL, 'vault_coin',             'EMAMI_PC',  'debit',  false),
  ('company', NULL, 'trading_position_irr',   'IRR',       'credit', true),
  ('company', NULL, 'trading_position_xau',   'XAU750_MG', 'credit', true),
  ('company', NULL, 'trading_position_emami', 'EMAMI_PC',  'credit', true),
  ('company', NULL, 'fee_revenue',            'IRR',       'credit', false),
  ('company', NULL, 'trading_result',         'IRR',       'credit', true),
  ('company', NULL, 'suspense',               'IRR',       'credit', false),
  ('company', NULL, 'rounding',               'IRR',       'credit', true),
  ('company', NULL, 'rounding',               'XAU750_MG', 'credit', true),
  ('company', NULL, 'capital',                'IRR',       'credit', true),
  ('company', NULL, 'capital',                'XAU750_MG', 'credit', true),
  ('company', NULL, 'capital',                'EMAMI_PC',  'credit', true);

-- ---------------------------------------------------------------------------
-- Grants. SELECT ... FOR UPDATE needs UPDATE on at least one column, so the app role
-- gets column-level UPDATE(updated_at) on balances only: it can lock rows but can
-- never change a balance directly.
-- ---------------------------------------------------------------------------
SELECT app_grant('ledger_accounts', 'SELECT, INSERT');
SELECT app_grant('ledger_journals', 'SELECT, INSERT');
SELECT app_grant('ledger_entries', 'SELECT, INSERT');
SELECT app_grant('ledger_account_balances', 'SELECT');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sharghi_app') THEN
    GRANT UPDATE (updated_at) ON ledger_account_balances TO sharghi_app;
  END IF;
END $$;
