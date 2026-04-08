import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { parseAndNormalizeCsv } from './csv-ingest.js';
import { NormalizedIngestStore } from './normalized-ingest-store.js';
import { scoreWorkspace } from './scoring.js';
import type { DiscoveredService, Endpoint, Dependency } from '../../../packages/domain/src/index.js';

const port = Number(process.env.PORT || 4174);
const dataRoot = process.env.DISCOVER_DATA_DIR || path.join(process.cwd(), '.data', 'discover-api');

// In-memory services store (MVP)
const servicesStore = new Map<string, DiscoveredService>();

let serviceCounter = 0;
function nextId(): string {
  return `svc-${++serviceCounter}`;
}

function writeJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  await once(req, 'end');
  return Buffer.concat(chunks).toString('utf8');
}

interface RegisterServiceBody {
  name?: unknown;
  workspaceId?: unknown;
  endpoints?: unknown;
  dependencies?: unknown;
}

export function createHandler(store = new NormalizedIngestStore(dataRoot), scoringDataRoot = dataRoot) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method === 'GET' && req.url === '/health') {
      writeJson(res, 200, { status: 'ok', service: 'discover-api' });
      return;
    }

    // GET /services — list all discovered services
    if (req.method === 'GET' && req.url === '/services') {
      writeJson(res, 200, { services: Array.from(servicesStore.values()) });
      return;
    }

    // POST /services — register a service
    if (req.method === 'POST' && req.url === '/services') {
      let body: RegisterServiceBody;
      try {
        body = JSON.parse(await readRequestBody(req)) as RegisterServiceBody;
      } catch {
        writeJson(res, 400, { error: 'invalid_json', message: 'Request body must be valid JSON.' });
        return;
      }

      if (typeof body.name !== 'string' || !body.name.trim()) {
        writeJson(res, 400, { error: 'validation_failed', message: 'Field "name" is required.' });
        return;
      }
      if (typeof body.workspaceId !== 'string' || !body.workspaceId.trim()) {
        writeJson(res, 400, { error: 'validation_failed', message: 'Field "workspaceId" is required.' });
        return;
      }

      const id = nextId();
      const service: DiscoveredService = {
        id,
        name: body.name.trim(),
        workspaceId: body.workspaceId.trim(),
        endpoints: Array.isArray(body.endpoints) ? (body.endpoints as Endpoint[]) : [],
        dependencies: Array.isArray(body.dependencies) ? (body.dependencies as Dependency[]) : [],
        discoveredAt: new Date().toISOString(),
      };

      servicesStore.set(id, service);
      writeJson(res, 201, service);
      return;
    }

    // GET /services/:id — get service detail
    const serviceDetailMatch = req.method === 'GET' && req.url?.match(/^\/services\/([^/?]+)$/);
    if (serviceDetailMatch) {
      const id = decodeURIComponent(serviceDetailMatch[1]);
      const service = servicesStore.get(id);
      if (!service) {
        writeJson(res, 404, { error: 'not_found', message: `Service "${id}" not found.` });
        return;
      }
      writeJson(res, 200, service);
      return;
    }

    if (req.method === 'POST' && req.url === '/ingest/csv') {
      const workspaceId = (req.headers['x-workspace-id'] as string | undefined)?.trim();
      if (!workspaceId) {
        writeJson(res, 400, {
          error: 'workspace_required',
          message: 'Missing x-workspace-id header.',
          remediation: 'Send x-workspace-id so records can be stored in the correct workspace boundary.'
        });
        return;
      }

      const csvBody = await readRequestBody(req);
      const result = parseAndNormalizeCsv(csvBody);

      if (result.errors.length > 0) {
        writeJson(res, 400, {
          error: 'schema_validation_failed',
          message: 'CSV failed validation.',
          errors: result.errors
        });
        return;
      }

      const persisted = await store.persist({
        workspaceId,
        ingestKey: result.ingestKey,
        records: result.records
      });

      writeJson(res, persisted.deduped ? 200 : 201, {
        status: persisted.deduped ? 'deduped' : 'ingested',
        workspaceId: persisted.workspaceId,
        ingestKey: persisted.ingestKey,
        recordsReceived: result.rawRows,
        recordsPersisted: persisted.recordCount,
        deduped: persisted.deduped
      });
      return;
    }

    const scoresMatch = req.method === 'GET' && req.url?.match(/^\/scores\/([^/?]+)$/);
    if (scoresMatch) {
      const workspaceId = decodeURIComponent(scoresMatch[1]);
      const results = await scoreWorkspace(workspaceId, scoringDataRoot);
      writeJson(res, 200, { workspaceId, scores: results });
      return;
    }

    const servicesMatch = req.method === 'GET' && req.url?.match(/^\/services\/([^/?]+)$/);
    if (servicesMatch) {
      const workspaceId = decodeURIComponent(servicesMatch[1]);
      const records = await store.readRecords(workspaceId);
      const scores = await scoreWorkspace(workspaceId, scoringDataRoot);

      const scoreMap = new Map(scores.map((s) => [s.serviceName, s]));

      const byService = new Map<string, { endpoints: Array<{ method: string; path: string }>; ownerTeams: Set<string> }>();
      for (const r of records) {
        if (!byService.has(r.serviceName)) {
          byService.set(r.serviceName, { endpoints: [], ownerTeams: new Set() });
        }
        const svc = byService.get(r.serviceName)!;
        const key = `${r.method}:${r.endpoint}`;
        if (!svc.endpoints.find((e) => `${e.method}:${e.path}` === key)) {
          svc.endpoints.push({ method: r.method, path: r.endpoint });
        }
        if (r.ownerTeam) svc.ownerTeams.add(r.ownerTeam);
      }

      const services = Array.from(byService.entries()).map(([name, data]) => {
        const score = scoreMap.get(name);
        return {
          name,
          endpointCount: data.endpoints.length,
          endpoints: data.endpoints,
          ownerTeams: Array.from(data.ownerTeams),
          score: score?.score ?? 0,
          envOnlyProd: score?.envOnlyProd ?? false,
          missingOwnerTeamCount: score?.missingOwnerTeamCount ?? 0,
        };
      });

      services.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

      writeJson(res, 200, { workspaceId, services });
      return;
    }

    writeJson(res, 404, {
      error: 'not_found',
      message: 'Route not found',
      availableRoutes: [
        'GET /health',
        'GET /services',
        'POST /services',
        'GET /services/:id',
        'GET /scores/:workspaceId',
        'POST /ingest/csv',
      ]
    });
  };
}

if (require.main === module) {
  const server = http.createServer((req, res) => {
    void createHandler()(req, res);
  });

  server.listen(port, () => {
    console.log(`discover-api listening on http://127.0.0.1:${port}`);
  });
}
