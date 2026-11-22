# ADR 0003 — PostgreSQL 18 + Kysely

## Status

Accepted — Phase 0

## Context

Money correctness requires explicit SQL, locks, and transactions. PostgreSQL 19 is GA but the brief defers until minor releases and a restore drill.

## Decision

- Database: **PostgreSQL 18.7**
- Access: **Kysely 0.29.9** with hand-written SQL in `db/migrations`
- Jobs: **pg-boss 12.39.0** (wired from Phase 1+)

## Consequences

- No ORM hidden writes; reviewers see SQL.
- Stay on 18.x until ops completes a 19 restore drill.
