-- 028_audit_by_time.sql — admin slice E: AdminAudit filters the trail by Tehran day.
-- Without an index on the time every page would scan the whole (append-only, growing) table.
-- Forward-only.

CREATE INDEX audit_events_created_idx ON audit_events (created_at DESC);
