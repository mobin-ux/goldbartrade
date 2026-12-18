-- 034_broadcasts.sql — Phase 6 slice d (part 2): broadcasts (AdminBroadcast).
-- Forward-only.
--
-- Staff with `send_broadcasts` (general manager and support, P6-33) write one message to a group of
-- customers, now or at a set time. The worker sends the scheduled ones. Recipients are fixed when
-- the message goes out: one row per customer, which also records who opened or dismissed it.
-- Channels are in-app only (P6-34): a notification, or a banner on the home screen.

INSERT INTO permissions (code, description) VALUES
  ('send_broadcasts', 'Send messages to customers');

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'send_broadcasts' FROM roles r WHERE r.code IN ('GENERAL_MANAGER', 'SUPPORT');

CREATE TABLE broadcasts (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  channel        text NOT NULL CHECK (channel IN ('IN_APP', 'HOME_BANNER')),
  audience       text NOT NULL CHECK (audience IN ('ALL', 'GOLD_HOLDERS', 'LEVEL_3', 'NO_RECENT_TRADE')),
  title          text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  body           text NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  status         text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'SENT', 'CANCELLED')),
  -- when it is due; the moment it was written for a message sent at once
  scheduled_at   timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz,
  -- customers it reached, fixed when it was sent
  recipients     integer CHECK (recipients IS NULL OR recipients >= 0),
  -- a banner leaves the home screen at this time
  banner_until   timestamptz,
  created_by     uuid NOT NULL REFERENCES staff_users (id),
  cancelled_by   uuid REFERENCES staff_users (id),
  cancelled_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'SENT') = (sent_at IS NOT NULL)),
  CHECK ((status = 'SENT') = (recipients IS NOT NULL)),
  CHECK ((status = 'SENT' AND channel = 'HOME_BANNER') = (banner_until IS NOT NULL)),
  CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL)),
  CHECK ((status = 'CANCELLED') = (cancelled_by IS NOT NULL))
);
CREATE INDEX broadcasts_due_idx ON broadcasts (scheduled_at) WHERE status = 'SCHEDULED';
CREATE INDEX broadcasts_recent_idx ON broadcasts (created_at DESC);
SELECT app_grant('broadcasts', 'SELECT, INSERT, UPDATE');

CREATE TABLE broadcast_recipients (
  broadcast_id     uuid NOT NULL REFERENCES broadcasts (id),
  customer_id      uuid NOT NULL REFERENCES customers (id),
  -- the in-app notification this message made; null for a banner
  notification_id  uuid REFERENCES customer_notifications (id),
  opened_at        timestamptz,
  dismissed_at     timestamptz,
  PRIMARY KEY (broadcast_id, customer_id)
);
CREATE INDEX broadcast_recipients_customer_idx ON broadcast_recipients (customer_id, broadcast_id);
SELECT app_grant('broadcast_recipients', 'SELECT, INSERT, UPDATE');

INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
  -- Days a home banner stays up unless the customer closes it first.
  ('broadcast.banner_days',    '7',  'integer', false),
  -- AdminBroadcast "بدون معامله در ۳۰ روز": days without a completed order.
  ('broadcast.no_trade_days',  '30', 'integer', false);
