import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedRecord } from './csv-ingest';

export interface ScoreResult {
  serviceName: string;
  score: number;
  endpointCount: number;
  missingOwnerTeamCount: number;
  envOnlyProd: boolean;
}

function sanitizeWorkspaceId(workspaceId: string): string {
  return workspaceId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function readNdjson(filePath: string): Promise<NormalizedRecord[]> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    return [];
  }

  const records: NormalizedRecord[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    records.push(JSON.parse(trimmed) as NormalizedRecord);
  }
  return records;
}

export function scoreRecords(records: NormalizedRecord[]): ScoreResult[] {
  const byService = new Map<string, NormalizedRecord[]>();

  for (const record of records) {
    const existing = byService.get(record.serviceName);
    if (existing) {
      existing.push(record);
    } else {
      byService.set(record.serviceName, [record]);
    }
  }

  const results: ScoreResult[] = [];

  for (const [serviceName, serviceRecords] of byService) {
    const uniqueEndpoints = new Set(serviceRecords.map((r) => `${r.method}:${r.endpoint}`));
    const endpointCount = uniqueEndpoints.size;

    const missingOwnerTeamCount = serviceRecords.filter((r) => r.ownerTeam.trim() === '').length;

    const environments = new Set(serviceRecords.map((r) => r.environment.toLowerCase()));
    const envOnlyProd = environments.size === 1 && environments.has('prod');

    const score = endpointCount + missingOwnerTeamCount * 5 + (envOnlyProd ? 10 : 0);

    results.push({ serviceName, score, endpointCount, missingOwnerTeamCount, envOnlyProd });
  }

  results.sort((a, b) => b.score - a.score || a.serviceName.localeCompare(b.serviceName));

  return results;
}

export async function scoreWorkspace(workspaceId: string, dataRoot: string): Promise<ScoreResult[]> {
  const safeId = sanitizeWorkspaceId(workspaceId);
  const recordsPath = path.join(dataRoot, safeId, 'normalized-records.ndjson');
  const records = await readNdjson(recordsPath);
  return scoreRecords(records);
}
