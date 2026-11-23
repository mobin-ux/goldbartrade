# ADR 0008 — Phase 3 SSE: in-process bus fed from committed rows

## Status

Accepted — Phase 3 (refines ADR 0005)

## Context

P3-11 needs prices, order status and desk-queue changes pushed to the customer PWA and the admin
panel, with `Last-Event-ID` resume and a polling fallback. Phase 3 runs one API instance; Valkey is
not wired yet. Publishing straight from services would leak events of transactions that later roll
back, and no money transaction may call out to anything.

## Decision

- `EventBus` (in-process, per API instance): fan-out to open streams plus a 256-event ring buffer.
  Event ids are `<boot id>.<sequence>`; an id from another boot or older than the buffer gets a
  `resync` event and the client refetches.
- `StreamRelay` feeds the bus by polling **committed** rows every `SSE_RELAY_MS` (default 500 ms):
  `price.published` outbox events and the append-only `order_events` timeline (every transition,
  claims and hand-overs included). It re-reads a 30 s overlap behind its cursor (`created_at` is the
  transaction start) and de-duplicates by row id.
- Streams: `GET /v1/stream` (customer guard; prices + the session customer's own order status) and
  `GET /v1/staff/stream` (staff guard; prices + desk changes). Payloads are ids and customer-safe
  states only; clients invalidate queries and refetch over the normal API.
- Clients read the stream with `fetch` (not `EventSource`) so the CSRF and device headers go along;
  they keep their existing polling as the fallback.

## Consequences

- Up to ~0.5 s extra latency versus in-transaction publishing; no event for a rolled-back change.
- Multi-instance fan-out needs Valkey pub/sub (or each instance polling, which already works because
  the relay reads the database): resume ids are per instance, so a client switching instance resyncs.
- The relay reads `outbox_events` without marking them published, like the notification stub.
