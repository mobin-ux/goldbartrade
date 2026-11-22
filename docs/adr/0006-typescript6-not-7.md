# ADR 0006 — TypeScript 6 (not 7 yet)

## Status

Accepted — Phase 0

## Context

TypeScript 7.0.2 is on npm. NestJS 12 CLI / schematics officially depend on TypeScript ~6.0.2. TS 7's programmatic API arrives in 7.1.

## Decision

Pin **TypeScript 6.0.3** everywhere until Nest CLI, ESLint, and Vitest fully support TS 7 APIs.

## Consequences

- Avoids toolchain split in a money system.
- Revisit when the full chain supports TS 7.1+.
