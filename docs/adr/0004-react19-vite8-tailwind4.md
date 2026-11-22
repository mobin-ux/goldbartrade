# ADR 0004 — React 19.3 + Vite 8 + Tailwind 4

## Status

Accepted — Phase 0

## Context

Both apps are authenticated SPAs (no SEO). Design tokens must remain the single visual source of truth.

## Decision

- **React 19.3.1** with React Compiler plugin
- **Vite 8.3.8**
- **Tailwind CSS 4.3.5** theme generated from `tokens.json`
- **TanStack Router / Query**, **React Aria Components**, **React Hook Form + Zod**
- Customer app: **vite-plugin-pwa 2.0.0**

## Consequences

- Static hosting is simple; self-hosted assets only.
- Components consume semantic tokens only.
