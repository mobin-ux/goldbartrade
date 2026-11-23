-- 009_inventory.sql
-- Phase 4 slice 1: piece-level inventory in the company safe, dual-control safe access, the
-- daily vault count and reconciliation items (docs/specs/PHASE_4_PLAN.md §1.1, P4-1 … P4-4).
--
-- Physical truth (P4-1): assayed pieces / sealed coin batches in FREE or RESERVED_DELIVERY.
-- Every FREE intake posts a matching vault journal, so ledger vault ↔ pieces stay aligned.
-- eq750_mg = floor(scale_weight_mg × purity_ppt / 750) (P4-2), checked here as well as in code.

-- P4-3: the general manager opens the safe too (the matrix only had TREASURY).
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'open_safe' FROM roles r WHERE r.code = 'GENERAL_MANAGER'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Dual-control safe access (P4-3). Opener requests, a different staff member confirms, then the
-- session is OPEN until closed. Unconfirmed requests are CANCELLED on close.
-- ---------------------------------------------------------------------------
CREATE TABLE safe_access_log (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  purpose       text NOT NULL CHECK (purpose IN ('COUNT', 'INTAKE', 'OUTBOUND', 'INSPECT')),
  state         text NOT NULL CHECK (state IN ('AWAITING_CONFIRM', 'OPEN', 'CLOSED', 'CANCELLED')),
  opener_id     uuid NOT NULL REFERENCES staff_users (id),
  confirmer_id  uuid REFERENCES staff_users (id),
  requested_at  timestamptz NOT NULL DEFAULT now(),
  opened_at     timestamptz,
  closed_at     timestamptz,
  closed_by     uuid REFERENCES staff_users (id),
  note          text CHECK (note IS NULL OR length(note) <= 500),
  version       integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT safe_access_dual_control CHECK (confirmer_id IS NULL OR confirmer_id <> opener_id),
  CONSTRAINT safe_access_open_confirmed CHECK (
    state NOT IN ('OPEN', 'CLOSED') OR (confirmer_id IS NOT NULL AND opened_at IS NOT NULL)),
  CONSTRAINT safe_access_closed_shape CHECK (
    state NOT IN ('CLOSED', 'CANCELLED') OR (closed_at IS NOT NULL AND closed_by IS NOT NULL))
);
CREATE INDEX safe_access_log_recent_idx ON safe_access_log (requested_at DESC);

CREATE OR REPLACE FUNCTION safe_access_log_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'confirmer_id', 'opened_at', 'closed_at', 'closed_by', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'safe access log rows cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state IN ('CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'safe session % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'safe session % is immutable apart from its state', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.confirmer_id IS NOT NULL AND NEW.confirmer_id IS DISTINCT FROM OLD.confirmer_id THEN
    RAISE EXCEPTION 'safe session % confirmer is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'safe session % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER safe_access_log_guard_bud BEFORE UPDATE OR DELETE ON safe_access_log
  FOR EACH ROW EXECUTE FUNCTION safe_access_log_guard();
CREATE TRIGGER safe_access_log_no_truncate BEFORE TRUNCATE ON safe_access_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Pieces (P4-10 codes: P- melted, B- delivery bar, C- coin batch, H- in transit from a hedge)
-- ---------------------------------------------------------------------------
CREATE TABLE inventory_code_counters (
  prefix      text PRIMARY KEY CHECK (prefix IN ('P', 'B', 'C', 'H')),
  last_value  bigint NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);
INSERT INTO inventory_code_counters (prefix) VALUES ('P'), ('B'), ('C'), ('H');

CREATE TABLE inventory_pieces (
  id                        uuid PRIMARY KEY DEFAULT uuidv7(),
  code                      text NOT NULL UNIQUE CHECK (code ~ '^[PBCH]-[0-9]{4,}$'),
  kind                      text NOT NULL CHECK (kind IN ('MELTED', 'DELIVERY_BAR', 'COIN_BATCH', 'HEDGE_IN_TRANSIT')),
  status                    text NOT NULL CHECK (status IN ('IN_TRANSIT', 'FREE', 'RESERVED_DELIVERY', 'DELIVERED', 'CONVERTED')),
  -- gold kinds only (mg on the scale); coin batches carry coin_count instead
  scale_weight_mg           bigint CHECK (scale_weight_mg IS NULL OR scale_weight_mg > 0),
  purity_ppt                bigint CHECK (purity_ppt IS NULL OR (purity_ppt > 0 AND purity_ppt <= 1000)),
  eq750_mg                  bigint CHECK (eq750_mg IS NULL OR eq750_mg >= 0),
  coin_count                bigint CHECK (coin_count IS NULL OR coin_count > 0),
  assay_code                text CHECK (assay_code IS NULL OR length(assay_code) BETWEEN 1 AND 64),
  lab                       text CHECK (lab IS NULL OR length(lab) BETWEEN 1 AND 100),
  seal_number               text CHECK (seal_number IS NULL OR length(seal_number) BETWEEN 1 AND 64),
  location                  text NOT NULL CHECK (length(location) BETWEEN 1 AND 100),
  reserved_for_delivery_id  uuid,
  source_hedge_leg_id       uuid,
  intake_journal_id         uuid REFERENCES ledger_journals (id),
  created_by                uuid REFERENCES staff_users (id),
  version                   integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_pieces_code_prefix CHECK (
    (kind = 'MELTED' AND code LIKE 'P-%')
    OR (kind = 'DELIVERY_BAR' AND code LIKE 'B-%')
    OR (kind = 'COIN_BATCH' AND code LIKE 'C-%')
    OR (kind = 'HEDGE_IN_TRANSIT' AND code LIKE 'H-%')),
  CONSTRAINT inventory_pieces_shape CHECK (
    (kind = 'COIN_BATCH' AND coin_count IS NOT NULL AND scale_weight_mg IS NULL AND purity_ppt IS NULL AND eq750_mg IS NULL)
    OR (kind <> 'COIN_BATCH' AND coin_count IS NULL AND scale_weight_mg IS NOT NULL)),
  CONSTRAINT inventory_pieces_eq750 CHECK (
    kind = 'COIN_BATCH'
    OR (purity_ppt IS NULL AND eq750_mg IS NULL)
    OR (purity_ppt IS NOT NULL AND eq750_mg = (scale_weight_mg * purity_ppt) / 750)),
  -- only assayed gold / sealed coin batches may sit in the safe as stock
  CONSTRAINT inventory_pieces_stock_assayed CHECK (
    status = 'IN_TRANSIT'
    OR (kind = 'COIN_BATCH' AND seal_number IS NOT NULL)
    OR (kind <> 'COIN_BATCH' AND purity_ppt IS NOT NULL AND assay_code IS NOT NULL)),
  CONSTRAINT inventory_pieces_reserved_has_delivery CHECK (
    status <> 'RESERVED_DELIVERY' OR reserved_for_delivery_id IS NOT NULL)
);
CREATE INDEX inventory_pieces_kind_status_idx ON inventory_pieces (kind, status);

-- No DELETE. Codes, kinds and origin never change; once the piece is stock (left IN_TRANSIT) its
-- weight / assay is frozen because the intake journal was posted for exactly that eq750. Status
-- changes follow the piece state machine (mirrored from the domain).
CREATE OR REPLACE FUNCTION inventory_pieces_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY[
    'status', 'scale_weight_mg', 'purity_ppt', 'eq750_mg', 'assay_code', 'lab', 'location',
    'reserved_for_delivery_id', 'intake_journal_id', 'version', 'updated_at'];
  assay constant text[] := ARRAY['scale_weight_mg', 'purity_ppt', 'eq750_mg', 'assay_code', 'lab'];
  n jsonb := to_jsonb(NEW);
  o jsonb := to_jsonb(OLD);
  k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'inventory pieces cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('DELIVERED', 'CONVERTED') THEN
    RAISE EXCEPTION 'piece % is final (%)', OLD.code, OLD.status USING ERRCODE = 'restrict_violation';
  END IF;
  IF (n - mutable) <> (o - mutable) THEN
    RAISE EXCEPTION 'piece % identity is immutable', OLD.code USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status <> 'IN_TRANSIT' THEN
    FOREACH k IN ARRAY assay LOOP
      IF n -> k IS DISTINCT FROM o -> k THEN
        RAISE EXCEPTION 'piece % weight and assay are frozen once in stock', OLD.code USING ERRCODE = 'restrict_violation';
      END IF;
    END LOOP;
  END IF;
  IF OLD.intake_journal_id IS NOT NULL AND NEW.intake_journal_id IS DISTINCT FROM OLD.intake_journal_id THEN
    RAISE EXCEPTION 'piece % intake journal is immutable', OLD.code USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
       ('IN_TRANSIT', 'FREE'), ('FREE', 'RESERVED_DELIVERY'), ('RESERVED_DELIVERY', 'FREE'),
       ('RESERVED_DELIVERY', 'DELIVERED'), ('FREE', 'CONVERTED')) THEN
    RAISE EXCEPTION 'piece % cannot move % -> %', OLD.code, OLD.status, NEW.status USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'piece % version must increase by one', OLD.code USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER inventory_pieces_guard_bud BEFORE UPDATE OR DELETE ON inventory_pieces
  FOR EACH ROW EXECUTE FUNCTION inventory_pieces_guard();
CREATE TRIGGER inventory_pieces_no_truncate BEFORE TRUNCATE ON inventory_pieces
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Append-only piece timeline (intake, receive, reserve, unreserve, deliver, convert, note).
CREATE TABLE inventory_piece_events (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  piece_id         uuid NOT NULL REFERENCES inventory_pieces (id),
  kind             text NOT NULL,
  from_status      text,
  to_status        text,
  actor_type       text NOT NULL CHECK (actor_type IN ('staff', 'system')),
  actor_id         uuid,
  safe_session_id  uuid REFERENCES safe_access_log (id),
  journal_id       uuid REFERENCES ledger_journals (id),
  data_json        jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_piece_events_piece_idx ON inventory_piece_events (piece_id, created_at, id);
CREATE TRIGGER inventory_piece_events_no_mutation BEFORE UPDATE OR DELETE ON inventory_piece_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER inventory_piece_events_no_truncate BEFORE TRUNCATE ON inventory_piece_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Backing totals (P4-1): the one definition of physical T, read by sell capacity and the count.
-- `*_stock_rows` = pieces that ever reached the safe; while zero, sell capacity keeps the Phase 3
-- ledger-vault source.
CREATE VIEW inventory_backing_totals AS
SELECT
  COALESCE(SUM(eq750_mg) FILTER (WHERE kind <> 'COIN_BATCH' AND backing), 0)::bigint AS gold_mg,
  COALESCE(SUM(coin_count) FILTER (WHERE kind = 'COIN_BATCH' AND backing), 0)::bigint AS coins,
  count(*) FILTER (WHERE kind <> 'COIN_BATCH' AND backing)::bigint AS gold_pieces,
  count(*) FILTER (WHERE kind = 'COIN_BATCH' AND backing)::bigint AS coin_batches,
  count(*) FILTER (WHERE kind <> 'COIN_BATCH' AND status <> 'IN_TRANSIT')::bigint AS gold_stock_rows,
  count(*) FILTER (WHERE kind = 'COIN_BATCH' AND status <> 'IN_TRANSIT')::bigint AS coin_stock_rows
FROM (
  SELECT p.kind, p.status, p.eq750_mg, p.coin_count,
         (p.status IN ('FREE', 'RESERVED_DELIVERY')
          AND CASE WHEN p.kind = 'COIN_BATCH' THEN p.seal_number IS NOT NULL
                   ELSE p.purity_ppt IS NOT NULL AND p.assay_code IS NOT NULL END) AS backing
    FROM inventory_pieces p
) x;

-- ---------------------------------------------------------------------------
-- Daily vault count. Starter records the counted figures; a different staff member confirms;
-- system T (backing pieces) and the ledger vault are snapshotted at confirmation.
-- ---------------------------------------------------------------------------
CREATE TABLE vault_counts (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  scheduled_for    date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Tehran')::date),
  state            text NOT NULL CHECK (state IN ('OPEN', 'AWAITING_CONFIRM', 'COMPLETED', 'CANCELLED')),
  safe_session_id  uuid REFERENCES safe_access_log (id),
  starter_id       uuid NOT NULL REFERENCES staff_users (id),
  confirmer_id     uuid REFERENCES staff_users (id),
  started_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz,
  gold_mg_counted  bigint CHECK (gold_mg_counted IS NULL OR gold_mg_counted >= 0),
  coins_counted    bigint CHECK (coins_counted IS NULL OR coins_counted >= 0),
  gold_mg_system   bigint,
  coins_system     bigint,
  gold_mg_ledger   bigint,
  coins_ledger     bigint,
  gold_diff_mg     bigint,
  coin_diff        bigint,
  note             text CHECK (note IS NULL OR length(note) <= 1000),
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vault_counts_dual_control CHECK (confirmer_id IS NULL OR confirmer_id <> starter_id),
  CONSTRAINT vault_counts_counted CHECK (
    state IN ('OPEN', 'CANCELLED') OR (gold_mg_counted IS NOT NULL AND coins_counted IS NOT NULL)),
  CONSTRAINT vault_counts_completed_shape CHECK (
    state <> 'COMPLETED' OR (
      confirmer_id IS NOT NULL AND completed_at IS NOT NULL
      AND gold_mg_system IS NOT NULL AND coins_system IS NOT NULL
      AND gold_mg_ledger IS NOT NULL AND coins_ledger IS NOT NULL
      AND gold_diff_mg = gold_mg_counted - gold_mg_system
      AND coin_diff = coins_counted - coins_system))
);
-- one count in progress at a time
CREATE UNIQUE INDEX vault_counts_one_active_uq ON vault_counts ((true)) WHERE state IN ('OPEN', 'AWAITING_CONFIRM');
CREATE INDEX vault_counts_recent_idx ON vault_counts (started_at DESC);

CREATE OR REPLACE FUNCTION vault_counts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY[
    'state', 'confirmer_id', 'completed_at', 'gold_mg_counted', 'coins_counted', 'gold_mg_system', 'coins_system',
    'gold_mg_ledger', 'coins_ledger', 'gold_diff_mg', 'coin_diff', 'note', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'vault counts cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'vault count % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'vault count % identity is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'vault count % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER vault_counts_guard_bud BEFORE UPDATE OR DELETE ON vault_counts
  FOR EACH ROW EXECUTE FUNCTION vault_counts_guard();
CREATE TRIGGER vault_counts_no_truncate BEFORE TRUNCATE ON vault_counts
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Optional per-piece tick marks for a count session (not driven by the API in slice 1).
CREATE TABLE vault_count_lines (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  vault_count_id    uuid NOT NULL REFERENCES vault_counts (id),
  piece_id          uuid NOT NULL REFERENCES inventory_pieces (id),
  present           boolean NOT NULL,
  counted_eq750_mg  bigint CHECK (counted_eq750_mg IS NULL OR counted_eq750_mg >= 0),
  counted_coins     bigint CHECK (counted_coins IS NULL OR counted_coins >= 0),
  created_by        uuid NOT NULL REFERENCES staff_users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vault_count_id, piece_id)
);
CREATE TRIGGER vault_count_lines_no_mutation BEFORE UPDATE OR DELETE ON vault_count_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER vault_count_lines_no_truncate BEFORE TRUNCATE ON vault_count_lines
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Reconciliation items (P4-4). A count difference never adjusts the ledger: it opens a
-- COUNT_DIFF item; while any is OPEN, auto-approval is off. Night close (P5) resolves it with a
-- correcting journal; a general manager may waive it.
-- ---------------------------------------------------------------------------
CREATE TABLE reconciliation_items (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  kind         text NOT NULL CHECK (kind IN ('COUNT_DIFF', 'ASSAY_DIFF')),
  state        text NOT NULL CHECK (state IN ('OPEN', 'WAIVED', 'RESOLVED')),
  ref_type     text NOT NULL,
  ref_id       uuid NOT NULL,
  unit         text NOT NULL CHECK (unit IN ('IRR', 'XAU750_MG', 'EMAMI_PC')),
  -- signed: counted − system (positive = more metal in the safe than the pieces say)
  amount       bigint NOT NULL CHECK (amount <> 0),
  note         text CHECK (note IS NULL OR length(note) <= 1000),
  resolved_by  uuid REFERENCES staff_users (id),
  resolved_at  timestamptz,
  version      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, ref_type, ref_id, unit),
  CONSTRAINT reconciliation_items_resolved_shape CHECK (
    state = 'OPEN' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX reconciliation_items_open_idx ON reconciliation_items (kind) WHERE state = 'OPEN';

CREATE OR REPLACE FUNCTION reconciliation_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'note', 'resolved_by', 'resolved_at', 'version', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reconciliation items cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.state <> 'OPEN' THEN
    RAISE EXCEPTION 'reconciliation item % is final (%)', OLD.id, OLD.state USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'reconciliation item % figures are immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'reconciliation item % version must increase by one', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reconciliation_items_guard_bud BEFORE UPDATE OR DELETE ON reconciliation_items
  FOR EACH ROW EXECUTE FUNCTION reconciliation_items_guard();
CREATE TRIGGER reconciliation_items_no_truncate BEFORE TRUNCATE ON reconciliation_items
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
SELECT app_grant('safe_access_log', 'SELECT, INSERT, UPDATE');
SELECT app_grant('inventory_code_counters', 'SELECT, UPDATE');
SELECT app_grant('inventory_pieces', 'SELECT, INSERT, UPDATE');
SELECT app_grant('inventory_piece_events', 'SELECT, INSERT');
SELECT app_grant('inventory_backing_totals', 'SELECT');
SELECT app_grant('vault_counts', 'SELECT, INSERT, UPDATE');
SELECT app_grant('vault_count_lines', 'SELECT, INSERT');
SELECT app_grant('reconciliation_items', 'SELECT, INSERT, UPDATE');
