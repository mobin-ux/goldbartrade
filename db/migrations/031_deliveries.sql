-- 031_deliveries.sql — Phase 6 slice b: physical delivery (Delivery, DeliveryDone, AdminDelivery).
-- Forward-only.
--
-- Brief §12 "Physical delivery": whole bars and whole coins only, collected in person at the
-- gallery. Booking moves the quantity available → reserved_delivery and takes the delivery fee
-- from the cash wallet in ONE journal (P6-2); cancelling reverses that journal. Staff set aside
-- specific bars / coins (READY) and a six-digit code goes to the customer by SMS (P6-3). At the
-- counter, inside a dual-control OUTBOUND safe session, staff confirm the national ID, the code
-- and a signed receipt scan; then Dr customer reserved_delivery / Cr vault posts and the pieces
-- leave inventory (DELIVERED).
--
-- P6-11: a customer gives up exactly the bar size; only a bar whose 750-equivalent equals the
-- size may be set aside. P6-12: coins come out of a sealed batch by splitting it (the old batch is
-- closed, a batch of the customer's coins and a re-sealed remainder take its place).

-- ---------------------------------------------------------------------------
-- Company account for delivery fees (kind allowed since 002, never created until now)
-- ---------------------------------------------------------------------------
INSERT INTO ledger_accounts (owner_type, owner_id, kind, unit, normal_side, can_go_negative) VALUES
  ('company', NULL, 'delivery_fee_revenue', 'IRR', 'credit', false);

-- ---------------------------------------------------------------------------
-- Deliveries
-- ---------------------------------------------------------------------------
CREATE TABLE deliveries (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  -- human number shown to customer and staff (code SG-D-<number>)
  number              bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
  customer_id         uuid NOT NULL REFERENCES customers (id),
  instrument_code     text NOT NULL CHECK (instrument_code IN ('GOLD_750', 'EMAMI_COIN')),
  -- gold: the bar size (mg of 750-equivalent); coins: NULL
  bar_size_mg         bigint CHECK (bar_size_mg IS NULL OR bar_size_mg > 0),
  item_count          integer NOT NULL CHECK (item_count BETWEEN 1 AND 100),
  -- what leaves the customer's balance: mg (gold) or pieces (coins)
  quantity            bigint NOT NULL CHECK (quantity > 0),
  fee_irr             bigint NOT NULL CHECK (fee_irr >= 0),
  status              text NOT NULL DEFAULT 'REQUESTED'
                      CHECK (status IN ('REQUESTED', 'READY', 'DELIVERED', 'CANCELLED')),
  slot_start          timestamptz NOT NULL,
  slot_end            timestamptz NOT NULL,
  book_journal_id     uuid NOT NULL UNIQUE REFERENCES ledger_journals (id),
  cancel_journal_id   uuid UNIQUE REFERENCES ledger_journals (id),
  deliver_journal_id  uuid UNIQUE REFERENCES ledger_journals (id),
  -- six-digit hand-over code: HMAC only, never the code
  code_hash           text,
  code_sent_at        timestamptz,
  code_attempts       integer NOT NULL DEFAULT 0 CHECK (code_attempts >= 0),
  prepared_by         uuid REFERENCES staff_users (id),
  prepared_at         timestamptz,
  safe_session_id     uuid REFERENCES safe_access_log (id),
  receipt_object_key  text CHECK (receipt_object_key IS NULL OR length(receipt_object_key) BETWEEN 1 AND 512),
  delivered_by        uuid REFERENCES staff_users (id),
  delivered_at        timestamptz,
  cancelled_by_type   text CHECK (cancelled_by_type IS NULL OR cancelled_by_type IN ('customer', 'staff')),
  cancelled_by        uuid,
  cancelled_at        timestamptz,
  cancel_reason       text CHECK (cancel_reason IS NULL OR length(cancel_reason) BETWEEN 1 AND 500),
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deliveries_slot CHECK (slot_end > slot_start),
  CONSTRAINT deliveries_shape CHECK (
    (instrument_code = 'GOLD_750' AND bar_size_mg IS NOT NULL AND quantity = bar_size_mg * item_count)
    OR (instrument_code = 'EMAMI_COIN' AND bar_size_mg IS NULL AND quantity = item_count)),
  CONSTRAINT deliveries_ready_shape CHECK (
    status NOT IN ('READY', 'DELIVERED')
    OR (code_hash IS NOT NULL AND code_sent_at IS NOT NULL AND prepared_by IS NOT NULL AND prepared_at IS NOT NULL)),
  CONSTRAINT deliveries_delivered_shape CHECK (
    status <> 'DELIVERED'
    OR (deliver_journal_id IS NOT NULL AND delivered_by IS NOT NULL AND delivered_at IS NOT NULL
        AND safe_session_id IS NOT NULL AND receipt_object_key IS NOT NULL)),
  CONSTRAINT deliveries_cancelled_shape CHECK (
    (status = 'CANCELLED') = (cancel_journal_id IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by_type IS NOT NULL))
);
CREATE INDEX deliveries_customer_idx ON deliveries (customer_id, created_at DESC, id);
CREATE INDEX deliveries_status_idx ON deliveries (status, slot_start);
-- slot capacity counts the open bookings of one slot
CREATE INDEX deliveries_open_slot_idx ON deliveries (slot_start) WHERE status IN ('REQUESTED', 'READY');

-- No DELETE. What was booked (customer, instrument, size, count, quantity, fee, booking journal)
-- never changes; status follows the delivery state machine; DELIVERED / CANCELLED are final.
CREATE OR REPLACE FUNCTION deliveries_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY[
    'status', 'slot_start', 'slot_end', 'cancel_journal_id', 'deliver_journal_id', 'code_hash',
    'code_sent_at', 'code_attempts', 'prepared_by', 'prepared_at', 'safe_session_id',
    'receipt_object_key', 'delivered_by', 'delivered_at', 'cancelled_by_type', 'cancelled_by',
    'cancelled_at', 'cancel_reason', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'deliveries cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('DELIVERED', 'CANCELLED') THEN
    RAISE EXCEPTION 'delivery % is final (%)', OLD.number, OLD.status USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'delivery % booking is immutable', OLD.number USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
       ('REQUESTED', 'READY'), ('REQUESTED', 'CANCELLED'),
       ('READY', 'DELIVERED'), ('READY', 'CANCELLED')) THEN
    RAISE EXCEPTION 'delivery % cannot move % -> %', OLD.number, OLD.status, NEW.status USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'delivery % version must increase by one', OLD.number USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER deliveries_guard_bud BEFORE UPDATE OR DELETE ON deliveries
  FOR EACH ROW EXECUTE FUNCTION deliveries_guard();
CREATE TRIGGER deliveries_no_truncate BEFORE TRUNCATE ON deliveries
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

SELECT app_grant('deliveries', 'SELECT, INSERT, UPDATE');

-- ---------------------------------------------------------------------------
-- Coin batches split for a delivery (P6-12) remember the batch they came from.
-- An identity column: the piece guard keeps it unchanged after insert.
-- ---------------------------------------------------------------------------
ALTER TABLE inventory_pieces ADD COLUMN split_from_id uuid REFERENCES inventory_pieces (id);

-- ---------------------------------------------------------------------------
-- Settings (P6-2, P6-13). Fees are Toman per bar of each size and per coin; null = not set yet,
-- and booking stays closed until every fee is set through a second approval.
-- ---------------------------------------------------------------------------
INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  ('delivery.fees_toman',
   '{"bars": {"1000": null, "2500": null, "5000": null, "10000": null, "20000": null}, "coin": null}',
   'json', true),
  ('delivery.slots',
   '[{"start": "10:00", "end": "12:00"}, {"start": "12:00", "end": "14:00"}, {"start": "16:00", "end": "18:00"}]',
   'json', false),
  ('delivery.slot_capacity',     '2',  'integer', false),
  ('delivery.booking_days',      '3',  'integer', false),
  -- PostgreSQL day of week (0 = Sunday … 6 = Saturday); Friday (5) closed
  ('delivery.open_weekdays',     '[6, 0, 1, 2, 3, 4]', 'json', false),
  ('delivery.min_lead_hours',    '24', 'integer', false),
  ('delivery.code_max_attempts', '5',  'integer', false),
  ('delivery.gallery',
   '{"name": "گالری شرقی گلد، اصفهان", "address": null, "hours": null}',
   'json', false);
