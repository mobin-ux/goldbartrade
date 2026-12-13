-- 029_staff_management.sql — admin slice E2: adding staff, role changes, 2FA resets (P1-14).
--
-- Staff are added through the CREATE_STAFF approval. When the second person approves, the server
-- generates a temporary password and an authenticator secret. Neither is ever stored in plaintext
-- (not in the approval payload, not in an idempotency response): they are kept encrypted in
-- `staff_credential_handoffs` for the approver alone, who can read them ONCE before they expire.
-- Reading them erases the ciphertext. The new member must change the password at first sign-in.
-- Forward-only.

ALTER TABLE staff_users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

CREATE TABLE staff_credential_handoffs (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  staff_id             uuid NOT NULL REFERENCES staff_users (id),
  -- the approver: the only person who may read these sign-in details
  issued_to            uuid NOT NULL REFERENCES staff_users (id),
  approval_request_id  uuid NOT NULL REFERENCES approval_requests (id),
  kind                 text NOT NULL CHECK (kind IN ('NEW_STAFF', 'RESET_2FA')),
  -- AES-256-GCM (identity field key) of {"password"?, "totpSecret"}; NULL once read
  secret_enc           text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL,
  revealed_at          timestamptz,
  CONSTRAINT staff_handoff_read_once CHECK (revealed_at IS NULL OR secret_enc IS NULL),
  CONSTRAINT staff_handoff_expiry CHECK (expires_at > created_at)
);
CREATE INDEX staff_credential_handoffs_issued_idx ON staff_credential_handoffs (issued_to, created_at DESC);
CREATE INDEX staff_credential_handoffs_staff_idx ON staff_credential_handoffs (staff_id);

SELECT app_grant('staff_credential_handoffs', 'SELECT, INSERT, UPDATE');

-- How long the approver has to read a new member's sign-in details (OPEN UI-84).
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('security.staff_credential_handoff_hours', '24', 'integer', false);
