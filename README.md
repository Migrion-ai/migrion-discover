# Migrion Discover

Foundation scaffold for the Discovery layer of Migrion.

## Scope right now

This repository currently contains only initial setup:
- repo/app scaffold
- architecture boundaries
- developer ergonomics baseline
- CI quality gates

It intentionally does **not** include product feature implementation yet.

## Quickstart

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run dev:web
pnpm run dev:api
```

## Structure

- `apps/discover-web` — placeholder web/app shell
- `services/discover-api` — placeholder API shell
- `packages/domain` — domain-facing types/contracts
- `packages/platform` — platform/integration layer entrypoints
- `docs/architecture.md` — architecture boundary notes
- `docs/ci-quality-gates.md` — CI expectations and failure triage
