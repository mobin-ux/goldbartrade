# ADR 0002 — NestJS 12 + Fastify + ESM

## Status

Accepted — Phase 0

## Context

The API needs clear module boundaries, DI, guards, and Standard Schema validation, with ESM-first Nest 12 packages.

## Decision

Use **NestJS 12.6.0** on the **Fastify** adapter, project **ESM**, Zod 4 schemas in `@sharghi/contracts`. Include official `@nestjs/observe@0.3.27` (0.x noted; revisit at 1.x).

## Consequences

- Aligns with Nest 12 defaults and CLI (TypeScript 6).
- Fastify performance and plugin model for HTTPS/SSE later.
- Observe package is pre-1.0; we accept per brief until a stable major ships.
