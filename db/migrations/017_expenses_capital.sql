-- 017_expenses_capital.sql — Phase 5 slice 2: operating expenses and capital movements (P5-10).
-- Forward-only. Both are real payments on the operating bank account, recorded with the bank
-- tracking number and posted only when a second person approves the stored command. Neither can
-- touch the customer-funds account (the 016 guard refuses EXPENSE / CAPITAL_* journals there).

INSERT INTO ledger_accounts (owner_type, owner_id, kind, unit, normal_side, can_go_negative) VALUES
  ('company', NULL, 'expenses', 'IRR', 'debit', false)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Expenses: Dr expenses / Cr operating_bank. Insert-only: a wrong expense is reversed through
-- REVERSE_JOURNAL (second approval), never edited.
-- ---------------------------------------------------------------------------
CREATE TABLE expenses (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  category              text NOT NULL CHECK (category IN ('SALARY', 'RENT', 'INSURANCE', 'SMS', 'OTHER')),
  amount_irr            bigint NOT NULL CHECK (amount_irr > 0),
  operating_account_id  uuid NOT NULL REFERENCES company_operating_accounts (id),
  bank_code             text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  tracking_number       text NOT NULL CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  paid_at               timestamptz NOT NULL,
  description           text NOT NULL CHECK (length(description) BETWEEN 1 AND 500),
  approval_request_id   uuid NOT NULL UNIQUE REFERENCES approval_requests (id),
  requested_by          uuid NOT NULL REFERENCES staff_users (id),
  approved_by           uuid NOT NULL REFERENCES staff_users (id),
  journal_id            uuid NOT NULL UNIQUE REFERENCES ledger_journals (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expenses_maker_checker CHECK (requested_by <> approved_by),
  CONSTRAINT expenses_tracking_uq UNIQUE (bank_code, tracking_number)
);
CREATE INDEX expenses_paid_idx ON expenses (paid_at DESC);
CREATE TRIGGER expenses_no_mutation BEFORE UPDATE OR DELETE ON expenses
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER expenses_no_truncate BEFORE TRUNCATE ON expenses
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Capital movements: INJECTION Dr operating_bank / Cr capital; WITHDRAWAL the reverse.
-- ---------------------------------------------------------------------------
CREATE TABLE capital_movements (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  direction             text NOT NULL CHECK (direction IN ('INJECTION', 'WITHDRAWAL')),
  amount_irr            bigint NOT NULL CHECK (amount_irr > 0),
  operating_account_id  uuid NOT NULL REFERENCES company_operating_accounts (id),
  bank_code             text NOT NULL CHECK (bank_code ~ '^[0-9]{3}$'),
  tracking_number       text NOT NULL CHECK (tracking_number ~ '^[A-Za-z0-9-]{4,64}$'),
  note                  text NOT NULL CHECK (length(note) BETWEEN 1 AND 500),
  approval_request_id   uuid NOT NULL UNIQUE REFERENCES approval_requests (id),
  requested_by          uuid NOT NULL REFERENCES staff_users (id),
  approved_by           uuid NOT NULL REFERENCES staff_users (id),
  journal_id            uuid NOT NULL UNIQUE REFERENCES ledger_journals (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT capital_movements_maker_checker CHECK (requested_by <> approved_by),
  CONSTRAINT capital_movements_tracking_uq UNIQUE (bank_code, tracking_number)
);
CREATE INDEX capital_movements_created_idx ON capital_movements (created_at DESC);
CREATE TRIGGER capital_movements_no_mutation BEFORE UPDATE OR DELETE ON capital_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER capital_movements_no_truncate BEFORE TRUNCATE ON capital_movements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

SELECT app_grant('expenses', 'SELECT, INSERT');
SELECT app_grant('capital_movements', 'SELECT, INSERT');
