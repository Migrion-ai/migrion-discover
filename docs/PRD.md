# PRD: migrion-discover MVP

**Status:** Draft · **Author:** Lead PM · **Date:** 2026-04-06

---

## 1. Problem Statement

Engineering teams at enterprises running large portfolios of legacy services have no reliable way to understand what they have before starting a migration. Service inventories live in spreadsheets, wikis, or tribal knowledge — and no one knows which services are the hardest to move, who owns them, or whether they even exist in non-prod environments. Without this baseline, migration planning is guesswork. migrion-discover gives teams a structured, scored view of their service landscape so they can prioritize migration work with evidence rather than gut feel.

---

## 2. Target User & Job-to-be-Done

**Primary user:** An engineering lead or platform architect at a mid-to-large enterprise preparing for a legacy modernization programme.

**Job-to-be-done:** "When I'm about to plan a migration, I want to quickly see which of my services are the most complex or risky to move, so I can sequence work accurately and avoid nasty surprises mid-project."

---

## 3. MVP Goals

Success for the migrion-discover MVP means:

- A team can upload a CSV of their service/endpoint inventory and immediately see a ranked list of services by migration complexity — no setup beyond a workspace ID.
- The ranking is explainable: each service shows the factors that drove its score (endpoint count, missing ownership, environment coverage).
- The workflow takes under 5 minutes from CSV to ranked list.
- At least one real customer team can validate the output is useful for migration sequencing.

---

## 4. User Stories

**US-1 — Upload inventory**
As an engineering lead, I can POST a CSV of service/endpoint records to discover-api so that my team's inventory is stored for analysis.
*Acceptance:* Valid CSV returns 201 with record count. Invalid CSV returns field-level errors with remediation hints.

**US-2 — View ranked service list**
As an engineering lead, I can retrieve a ranked list of services for my workspace so that I know which services are highest complexity/risk.
*Acceptance:* GET /scores/:workspaceId returns services ordered by score descending. Each row includes: service name, score, endpoint count, missing owner team count, env-only-prod flag.

**US-3 — Understand the score**
As an engineering lead, I can see the factors that compose a service's score so that I can explain the ranking to my team.
*Acceptance:* Score breakdown fields (endpointCount, missingOwnerTeamCount, envOnlyProd) are present in the API response and visible in the UI.

**US-4 — Re-upload without corruption**
As an engineering lead, I can re-upload an updated CSV for the same workspace so that my inventory stays current without duplicating records.
*Acceptance:* Re-uploading an identical file returns 200 with deduped=true. An updated file replaces the prior dataset cleanly.

**US-5 — See ranked list in browser**
As an engineering lead, I can open a browser, enter my workspace ID, and see the ranked service table so that I don't need to use curl or read raw JSON.
*Acceptance:* discover-web renders a table with rank, service name, score, and key score factors. No auth required for MVP.

---

## 5. Out of Scope for MVP

- Authentication / multi-user access control
- Multiple CSV sources per workspace (single-file ingest only)
- Editing or annotating services in the UI
- Historical score tracking / trend lines
- Export (CSV/PDF) of the ranked list
- Integration with external systems (Jira, Confluence, GitHub, etc.)
- Automated CSV ingestion (scheduled pulls, webhook triggers)
- Custom scoring weight configuration
- Support for non-CSV formats (YAML, JSON, API crawl)

---

## 6. Open Questions

1. **Scoring model validity** — The current scoring heuristic (endpoint count + ownership gaps + prod-only env) is a hypothesis. Do real migration teams agree these factors are meaningful, or are there others (e.g. # of downstream dependencies, tech stack age) that outweigh them? Needs one customer validation call before v1.1.

2. **Workspace identity** — Currently the workspace ID is a free-form header value. Should it be tied to a user account or org for multi-team use? Deferred to post-MVP but the data model should not make this hard to add.

3. **Re-ingest behaviour** — Current dedupe is hash-based (same file = skip). If a team updates one row, the entire dataset is replaced. Is this the right UX or should we support incremental updates?

4. **Score interpretation threshold** — What score is "high risk"? Without a reference point, users can rank but not benchmark. We may need a simple low/medium/high band overlay even in MVP.

5. **TDD alignment** — Confirm with [MIGAA-39](/MIGAA/issues/MIGAA-39) engineer that the planned API surface (endpoints, data model) matches what is documented here before finalising both docs.
