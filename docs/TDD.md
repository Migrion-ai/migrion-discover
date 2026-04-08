# Technical Design Document: migrion-discover MVP

**Status:** Draft · **Author:** Lead Engineer · **Date:** 2026-04-07 · **Updated:** 2026-04-08

---

## 1. System Overview

migrion-discover is a lightweight two-service system that helps engineering teams understand their service landscape before a migration. Teams can connect a 3rd-party GitHub repository, and the system automatically discovers services, endpoints, and dependencies by scanning the codebase. Additionally, teams can upload a CSV inventory as a supplementary or standalone input. The backend (`discover-api`) handles GitHub repo connection, automated code analysis, CSV validation, normalised record storage, and scoring. A thin frontend shell (`discover-web`) will render the ranked table in a browser without authentication. All state is stored as NDJSON files on local disk, keyed by a caller-supplied workspace ID.

---

## 2. Architecture Diagram

```
 Browser / curl
       │
       ├─ POST /repos/connect  (x-workspace-id header)
       │        │
       │   discover-api :4174
       │        │
       │   repo-connector.ts ──► GitHub API (full repo access)
       │        │
       │   repo-analyzer.ts ──► clones/reads repo content
       │        │                 ├── route/endpoint detection
       │        │                 ├── service boundary detection
       │        │                 ├── dependency extraction
       │        │                 └── ownership heuristics (CODEOWNERS, etc.)
       │        │
       │        ▼
       │   NormalizedIngestStore
       │        │
       │        ├─ POST /ingest/csv  (x-workspace-id header, supplementary input)
       │        │        │
       │        │   csv-ingest.ts ──► NormalizedIngestStore
       │        │
       │                  .data/discover-api/
       │                  └── {workspaceId}/
       │                       ├── ingest-index.json   (dedupe hash → metadata)
       │                       ├── normalized-records.ndjson
       │                       └── repo-connection.json (connected repo metadata)
       │
       ├─ GET /repos/{workspaceId}/status
       │        │
       │   Returns connection status, last scan timestamp, discovered stats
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
| **Repo Connector** | `services/discover-api/src/repo-connector.ts` | Accept a GitHub repo URL + access token, validate access, clone/fetch repo contents via GitHub API, store connection metadata |
| **Repo Analyzer** | `services/discover-api/src/repo-analyzer.ts` | Scan cloned repo for services, endpoints, dependencies, and ownership signals; produce `NormalizedRecord[]` from code analysis |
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
  sourceRow: number;     // 1-based row in original CSV (0 for repo-discovered records)
  source: "csv" | "repo"; // origin of this record
}
```
Stored as one JSON object per line in `normalized-records.ndjson`. Records from subsequent ingests are appended (not replaced) unless the ingest key matches a prior one.

### RepoConnection
```ts
{
  repoUrl: string;         // e.g. "https://github.com/org/repo"
  repoFullName: string;    // e.g. "org/repo"
  connectedAt: string;     // ISO-8601 timestamp
  lastScanAt: string;      // ISO-8601 timestamp of last analysis
  scanStatus: "pending" | "scanning" | "complete" | "error";
  defaultBranch: string;   // e.g. "main"
  discoveredServices: number;
  discoveredEndpoints: number;
  errorMessage?: string;   // populated when scanStatus is "error"
}
```
Stored as `repo-connection.json` within the workspace directory.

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

### MVP — GitHub repo connection (to build)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/repos/connect` | none | Connect a GitHub repo to a workspace. Requires `x-workspace-id` header. Body: `{ repoUrl, accessToken }`. Validates repo access, triggers initial scan. |
| `GET` | `/repos/:workspaceId/status` | none | Return `RepoConnection` status for workspace (scan progress, stats). |
| `POST` | `/repos/:workspaceId/rescan` | none | Trigger a re-scan of the connected repo to pick up changes. |

### MVP — UI (to build)

| Surface | Notes |
|---|---|
| Browser UI | `discover-web` — Render scored table (rank, service name, score, factors) — US-5 |
| Repo connect form | `discover-web` — Simple form to enter GitHub repo URL + personal access token, select workspace |

The `discover-web` UI needs to call `discover-api/scores/:workspaceId` and render a table. CORS or a proxy header may be needed if both run on different ports in production.

---

## 6. GitHub Repo Analysis — Discovery Strategy

The repo analyzer needs full read access to the connected repository (via GitHub personal access token or GitHub App installation token). Discovery performs the following scans:

### 6.1 Endpoint Detection
- Parse route definitions in common frameworks (Express, Fastify, Koa, NestJS, Spring, Flask, Django, Rails, etc.)
- Detect HTTP method + path patterns from decorators, route registrations, and handler files
- Map each discovered route to a `NormalizedRecord`

### 6.2 Service Boundary Detection
- Identify service boundaries from directory structure (monorepo services, microservice folders)
- Use `package.json`, `Dockerfile`, `docker-compose.yml`, or build configs as service boundary signals
- Assign `serviceName` based on directory name, package name, or explicit service metadata

### 6.3 Dependency Extraction
- Parse `package.json`, `requirements.txt`, `go.mod`, `pom.xml`, `Gemfile`, etc.
- Identify inter-service dependencies from imports, API client references, or shared proto/schema files
- Feed dependency count into scoring (future scoring formula enhancement)

### 6.4 Ownership Heuristics
- Parse `CODEOWNERS` files to map directories/paths to team ownership
- Fall back to git blame frequency for top contributors per service
- Populate `ownerTeam` field; leave empty if no signal found (triggers scoring penalty)

### 6.5 Environment Detection
- Scan for environment-specific configs (`.env.production`, `config/staging.yml`, Kubernetes manifests with env labels)
- Populate `environment` field per detected deployment target

---

## 7. Out of MVP Scope

- Authentication / workspace ownership (repo tokens are caller-managed for MVP)
- Incremental CSV updates (row-level diff); current model appends whole dataset per ingest key
- Historical score trends
- Export (CSV/PDF)
- External integrations beyond GitHub (Jira, Confluence, GitLab, Bitbucket)
- Custom scoring weights
- Webhook-based automatic re-scan on push
- GitHub App installation flow (MVP uses personal access tokens)
- Dependency graph visualization
- Multi-repo workspaces (one repo per workspace for MVP)

---

## 8. Open Questions / Risks

1. **Re-ingest semantics:** Records from different ingests are appended. If a team updates one row and re-uploads, both the old and new record sets accumulate unless they generate the same hash. The scoring engine reads all records for a workspace. This can skew scores after re-upload without a full workspace reset mechanism. Risk: medium. Mitigation needed before general availability.

2. **Scoring model validity:** The formula is a first hypothesis. Endpoint count and ownership gaps are reasonable proxies, but downstream dependency count and tech-stack age may matter more. Needs one customer validation call before v1.1. Repo analysis will surface dependency data that can feed into an enhanced formula post-MVP.

3. **Workspace ID collisions:** Workspace IDs are free-form strings sanitised to `[a-zA-Z0-9_-]`. No uniqueness enforcement across callers. Two teams using the same ID share the same NDJSON file. Deferred to post-MVP (ties to auth).

4. **discover-web → discover-api coupling:** The web shell calls the API directly from the browser. No proxy or CORS config exists yet. Needs resolution before the UI milestone lands.

5. **No structured logging or error surfacing:** All server errors surface as generic 404/400. Observability is minimal for an MVP that needs customer validation.

6. **GitHub token security:** MVP stores the access token in memory for the duration of the scan only — it is not persisted to disk. The `repo-connection.json` file stores repo metadata but not the token. Re-scans require the token to be re-supplied. This is intentionally limited for MVP; a GitHub App flow or encrypted token store is deferred.

7. **Repo size / scan performance:** Large monorepos (100k+ files) may take significant time to analyze. MVP should implement a file-count cap or directory depth limit and report partial results with a warning. Need to determine reasonable limits through testing.

8. **Framework detection accuracy:** Automated endpoint detection depends on recognising framework-specific patterns. Coverage will start with the most common frameworks (Express, Spring, Flask, Rails) and expand based on customer feedback. False positives/negatives are expected — CSV upload remains available as a manual correction path.

9. **Rate limiting:** GitHub API rate limits (5,000 req/hr for authenticated users) could be hit during large repo scans. The analyzer should use the Git clone approach for file content rather than per-file API calls where possible.
