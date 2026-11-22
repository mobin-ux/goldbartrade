# ADR 0001 — pnpm workspaces + Turborepo

## Status

Accepted — Phase 0

## Context

We need one TypeScript codebase for API, worker, customer PWA, admin, and shared packages, with reproducible installs suitable for an Iran deployment that may lose international connectivity.

## Decision

Use **pnpm 12.21.0** workspaces and **Turborepo 2.11.13** for task orchestration. Pin Node **26.13.1** LTS via `.nvmrc` / `engines`.

## Consequences

- Single lockfile; filtered scripts per package.
- Domestic registry mirror can be swapped via `.npmrc` later without restructuring.
- Requires Corepack or explicit pnpm activation on developer machines.
