import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedRecord } from './csv-ingest.js';

interface IngestIndex {
  [ingestKey: string]: {
    ingestedAt: string;
    recordCount: number;
  };
}

export interface PersistResult {
  workspaceId: string;
  ingestKey: string;
  recordCount: number;
  deduped: boolean;
}

function sanitizeWorkspaceId(workspaceId: string): string {
  return workspaceId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export class NormalizedIngestStore {
  constructor(private readonly dataRoot: string) {}

  async persist(input: {
    workspaceId: string;
    ingestKey: string;
    records: NormalizedRecord[];
  }): Promise<PersistResult> {
    const { workspaceId, ingestKey, records } = input;
    const safeId = sanitizeWorkspaceId(workspaceId);
    const wsDir = path.join(this.dataRoot, safeId);

    await mkdir(wsDir, { recursive: true });

    const indexPath = path.join(wsDir, 'ingest-index.json');
    let index: IngestIndex = {};
    try {
      const raw = await readFile(indexPath, 'utf8');
      index = JSON.parse(raw) as IngestIndex;
    } catch {
      // no existing index
    }

    if (index[ingestKey]) {
      return { workspaceId, ingestKey, recordCount: index[ingestKey].recordCount, deduped: true };
    }

    const ndjsonPath = path.join(wsDir, 'normalized-records.ndjson');
    const lines = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
    await writeFile(ndjsonPath, lines, { flag: 'a', encoding: 'utf8' });

    index[ingestKey] = { ingestedAt: new Date().toISOString(), recordCount: records.length };
    await writeFile(indexPath, JSON.stringify(index, null, 2), 'utf8');

    return { workspaceId, ingestKey, recordCount: records.length, deduped: false };
  }
}
