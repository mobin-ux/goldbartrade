-- 026_customer_notes.sql — admin slice C: internal staff notes on a customer (AdminCustomer, UI-47).
-- Forward-only.
--
-- Staff write short notes on a customer's file; customers never see them. Notes are kept as
-- written: a correction is a new note, never an edit.

CREATE TABLE customer_notes (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id  uuid NOT NULL REFERENCES customers (id),
  author_id    uuid NOT NULL REFERENCES staff_users (id),
  text         text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 1000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_notes_customer_idx ON customer_notes (customer_id, created_at DESC, id);

CREATE TRIGGER customer_notes_no_mutation BEFORE UPDATE OR DELETE ON customer_notes
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER customer_notes_no_truncate BEFORE TRUNCATE ON customer_notes
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

SELECT app_grant('customer_notes', 'SELECT, INSERT');
