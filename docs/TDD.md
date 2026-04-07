# Technical Design Document: migrion-discover MVP

**Status:** Draft · **Author:** Lead Engineer · **Date:** 2026-04-07

---

## 1. System Overview

migrion-discover is a lightweight two-service system that lets engineering teams upload a CSV inventory of their services and endpoints, then retrieve a ranked list of those services scored by migration complexity. The backend (`discover-api`) handles CSV validation, normalised record storage, and scoring. A thin frontend shell (`discover-web`) will render the ranked table in a browser without authentication. All state is stored as NDJSON files on local disk, keyed by a caller-supplied workspace ID.

---

## 2. Architecture Diagram

```
 Browser / curl
       │
       ├─ POST /ingest/csv  (x-workspace-id header)
       │        │
       │   discover-api :4174
       │        │
       │   csv-ingest.ts ──► NormalizedIngestStore
       │                           │
       │                  .data/discover-api/
       │                  └── {workspaceId}/
       │                       ├── ingest-index.json   (dedupe hash → metadata)
       │                       └── normalized-records.ndjson
       │
       └─ GET /scores/{workspaceId}
                │
           scoring.ts ──► reads ndjson ──► ScoreResult[]
                │
           JSON response (ranked, descending score)

 Browser
       │
   discover-web :4173   (static HTML shell — product UI not yet built)
```

---

## 3. Key Components

| Component | File(s) | Responsibility |
|---|---|---|
| **CSV Ingest** | `services/discover-api/src/csv-ingest.ts` | Parse CSV, resolve column aliases, validate required fields, return `NormalizedRecord[]` + SHA-256 `ingestKey` |
| **Ingest Store** | `services/discover-api/src/normalized-ingest-store.ts` | Persist records as NDJSON; deduplicate by `ingestKey`; maintain per-workspace `ingest-index.json` |
| **Scoring** | `services/discover-api/src/scoring.ts` | Group records by service, compute `ScoreResult`, sort descending |
| **HTTP Server** | `services/discover-api/src/server.ts` | Thin Node `http` router; no framework dependency |
| **Web Shell** | `apps/discover-web/src/server.ts` | Static HTML placeholder; product UI is next milestone |

---

## 4. Data Model

### NormalizedRecord
```ts
{
  serviceName: string;   // canonical service identifier
  endpoint: string;      // path/route
  method: string;        // HTTP method, uppercased
  ownerTeam: string;     // team responsible (empty = missing ownership signal)
  environment: string;   // defaults to "prod" if column absent
  sourceRow: number;     // 1-based row in original CSV
}
```
Stored as one JSON object per line in `normalized-records.ndjson`. Records from subsequent ingests are appended (not replaced) unless the ingest key matches a prior one.

### ScoreResult
```ts
{
  serviceName: string;
  score: number;               // composite risk/complexity score
  endpointCount: number;       // unique METHOD:path pairs
  missingOwnerTeamCount: number;
  envOnlyProd: boolean;        // true = no non-prod environment seen
}
```
**Scoring formula:** `score = endpointCount + (missingOwnerTeamCount × 5) + (envOnlyProd ? 10 : 0)`

---

## 5. API Surface

### Current (built)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | none | Liveness check |
| `POST` | `/ingest/csv` | none | Ingest CSV; requires `x-workspace-id` header |
| `GET` | `/scores/:workspaceId` | none | Return ranked `ScoreResult[]` for workspace |

### MVP still needed

| Method | Path | Notes |
|---|---|---|
| _(none for API)_ | — | API surface is complete for MVP per PRD user stories US-1–US-4 |
| Browser UI | `discover-web` | Render scored table (rank, service name, score, factors) — US-5 |

The `discover-web` UI needs to call `discover-api/scores/:workspaceId` and render a table. CORS or a proxy header may be needed if both run on different ports in production.

---

## 6. Out of MVP Scope

- Authentication / workspace ownership
- Incremental CSV updates (row-level diff); current model appends whole dataset per ingest key
- Historical score trends
- Export (CSV/PDF)
- External integrations (Jira, GitHub, Confluence)
- Custom scoring weights
- Non-CSV input formats
- Multi-file ingests per workspace

---

## 7. Open Questions / Risks

1. **Re-ingest semantics:** Records from different ingests are appended. If a team updates one row and re-uploads, both the old and new record sets accumulate unless they generate the same hash. The scoring engine reads all records for a workspace. This can skew scores after re-upload without a full workspace reset mechanism. Risk: medium. Mitigation needed before general availability.

2. **Scoring model validity:** The formula is a first hypothesis. Endpoint count and ownership gaps are reasonable proxies, but downstream dependency count and tech-stack age may matter more. Needs one customer validation call before v1.1.

3. **Workspace ID collisions:** Workspace IDs are free-form strings sanitised to `[a-zA-Z0-9_-]`. No uniqueness enforcement across callers. Two teams using the same ID share the same NDJSON file. Deferred to post-MVP (ties to auth).

4. **discover-web → discover-api coupling:** The web shell calls the API directly from the browser. No proxy or CORS config exists yet. Needs resolution before the UI milestone lands.

5. **No structured logging or error surfacing:** All server errors surface as generic 404/400. Observability is minimal for an MVP that needs customer validation.
