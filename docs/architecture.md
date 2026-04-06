# Architecture boundaries

## Current purpose

This repository is a foundation scaffold for Migrion Discover.

## Top-level responsibilities

- `apps/discover-web` — presentation/app shell only
- `services/discover-api` — API/service shell only
- `packages/domain` — domain concepts and contracts
- `packages/platform` — platform/integration abstractions
- `docs` — architecture, process, and operational documentation

## Guardrails

- No feature logic yet
- Keep boundaries explicit and boring
- Domain code should not depend on app shell code
- Platform code should stay implementation-oriented, not product-oriented
