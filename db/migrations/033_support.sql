-- 033_support.sql — Phase 6 slice d (part 1): support tickets (Support, AdminSupport).
-- Forward-only.
--
-- A customer opens a ticket with a topic, a subject and a first message, optionally linked to one
-- of their own orders, deposits, withdrawals or deliveries (checked by the service). Staff with
-- `answer_tickets` reply, write internal notes the customer never sees, assign and close.
-- Messages are append-only. The reply deadline runs on the database clock.

CREATE TABLE support_tickets (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  -- human number shown to customer and staff (code SG-T-<number>)
  number             bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
  customer_id        uuid NOT NULL REFERENCES customers (id),
  topic              text NOT NULL CHECK (topic IN ('TRADE', 'DEPOSIT', 'WITHDRAWAL', 'KYC', 'DELIVERY', 'ACCOUNT', 'OTHER')),
  subject            text NOT NULL CHECK (length(subject) BETWEEN 1 AND 120),
  link_type          text CHECK (link_type IS NULL OR link_type IN ('order', 'deposit', 'withdrawal', 'delivery')),
  link_id            uuid,
  -- OPEN: waits for staff; WAITING_CUSTOMER: staff replied last; CLOSED: read-only
  status             text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'WAITING_CUSTOMER', 'CLOSED')),
  assignee_id        uuid REFERENCES staff_users (id),
  -- set when the customer writes and staff owe a reply; cleared by a staff reply
  reply_due_at       timestamptz,
  first_response_at  timestamptz,
  last_message_at    timestamptz NOT NULL DEFAULT now(),
  closed_at          timestamptz,
  closed_by_type     text CHECK (closed_by_type IS NULL OR closed_by_type IN ('customer', 'staff')),
  version            integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((link_type IS NULL) = (link_id IS NULL)),
  CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)),
  CHECK (status <> 'OPEN' OR reply_due_at IS NOT NULL)
);
CREATE INDEX support_tickets_customer_idx ON support_tickets (customer_id, last_message_at DESC);
CREATE INDEX support_tickets_open_idx ON support_tickets (status, reply_due_at) WHERE status <> 'CLOSED';
SELECT app_grant('support_tickets', 'SELECT, INSERT, UPDATE');

CREATE TABLE support_messages (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  ticket_id    uuid NOT NULL REFERENCES support_tickets (id),
  author_type  text NOT NULL CHECK (author_type IN ('customer', 'staff')),
  staff_id     uuid REFERENCES staff_users (id),
  -- an internal note: staff only, never shown to the customer
  internal     boolean NOT NULL DEFAULT false,
  body         text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((author_type = 'staff') = (staff_id IS NOT NULL)),
  CHECK (author_type = 'staff' OR internal = false)
);
CREATE INDEX support_messages_ticket_idx ON support_messages (ticket_id, created_at);
-- append-only: no UPDATE or DELETE for the application role
SELECT app_grant('support_messages', 'SELECT, INSERT');

-- AdminSupport's "پاسخ‌های آماده": short texts staff drop into the reply box.
CREATE TABLE support_canned_replies (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  active      boolean NOT NULL DEFAULT true,
  created_by  uuid NOT NULL REFERENCES staff_users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
SELECT app_grant('support_canned_replies', 'SELECT, INSERT, UPDATE');

INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  -- Hours staff have to answer a customer's message (AdminSupport "مهلت پاسخ ۲ ساعت").
  ('support.reply_hours',                     '2',  'integer', false),
  -- AdminSupport KPI target for the first reply ("هدف: ۳۰ دقیقه").
  ('support.first_response_target_minutes',   '30', 'integer', false),
  -- Tickets a customer may have that are not closed.
  ('support.max_open_tickets',                '5',  'integer', false),
  -- Support.dc.html facts only the company can supply; null = not shown (P6-35).
  ('content.support',
   '{"phone": null, "hours": null, "goldStorage": null, "tradingHours": null, "terms": null, "privacy": null}',
   'json', false);
