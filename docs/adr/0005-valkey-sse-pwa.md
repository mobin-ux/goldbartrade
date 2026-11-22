# ADR 0005 — Valkey, SSE, PWA

## Status

Accepted — Phase 0

## Context

Need live price/desk fan-out and an installable customer app without storing balances outside PostgreSQL.

## Decision

- Cache / fan-out: **Valkey 9.2.0** (ioredis client), never authoritative for balances or order state
- Realtime: **SSE** with `Last-Event-ID` (commands remain HTTPS) — implemented from Phase 1+
- Customer app: Workbox PWA caching **shell and static assets only**

## Consequences

- Push is best-effort; SMS/in-app remain reliable channels.
- Offline disables trading in the PWA.
