import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { parseAndNormalizeCsv } from './csv-ingest';
import { NormalizedIngestStore } from './normalized-ingest-store';
import { scoreWorkspace } from './scoring';

const port = Number(process.env.PORT || 4174);
const dataRoot = process.env.DISCOVER_DATA_DIR || path.join(process.cwd(), '.data', 'discover-api');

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

export function createHandler(store = new NormalizedIngestStore(dataRoot), scoringDataRoot = dataRoot) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method === 'GET' && req.url === '/health') {
      writeJson(res, 200, { status: 'ok', service: 'discover-api' });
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
      availableRoutes: ['GET /health', 'GET /scores/:workspaceId', 'GET /services/:workspaceId', 'POST /ingest/csv']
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
