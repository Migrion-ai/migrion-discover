import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedRecord } from './csv-ingest.js';

interface IngestIndexEntry {
  ingestKey: string;
  recordCount: number;
  ingestedAt: string;
}

interface IngestIndex {
  entries: IngestIndexEntry[];
}

interface PersistInput {
  workspaceId: string;
  ingestKey: string;
  records: NormalizedRecord[];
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
  private dataRoot: string;

  constructor(dataRoot: string) {
    this.dataRoot = dataRoot;
  }

  private workspaceDir(workspaceId: string): string {
    return path.join(this.dataRoot, sanitizeWorkspaceId(workspaceId));
  }

  private async readIndex(dir: string): Promise<IngestIndex> {
    const indexPath = path.join(dir, 'ingest-index.json');
    try {
      const raw = await readFile(indexPath, 'utf8');
      return JSON.parse(raw) as IngestIndex;
    } catch {
      return { entries: [] };
    }
  }

  private async writeIndex(dir: string, index: IngestIndex): Promise<void> {
    const indexPath = path.join(dir, 'ingest-index.json');
    await writeFile(indexPath, JSON.stringify(index, null, 2), 'utf8');
  }

  async persist(input: PersistInput): Promise<PersistResult> {
    const { workspaceId, ingestKey, records } = input;
    const dir = this.workspaceDir(workspaceId);

    await mkdir(dir, { recursive: true });

    const index = await this.readIndex(dir);

    const existing = index.entries.find((e) => e.ingestKey === ingestKey);
    if (existing) {
      return {
        workspaceId,
        ingestKey,
        recordCount: existing.recordCount,
        deduped: true,
      };
    }

    const ndjsonPath = path.join(dir, 'normalized-records.ndjson');

    const lines = records.map((r) => JSON.stringify(r)).join('\n') + '\n';

    let appendMode = false;
    try {
      await access(ndjsonPath);
      appendMode = true;
    } catch {
      // file doesn't exist yet
    }

    if (appendMode) {
      const existingContent = await readFile(ndjsonPath, 'utf8');
      await writeFile(ndjsonPath, existingContent + lines, 'utf8');
    } else {
      await writeFile(ndjsonPath, lines, 'utf8');
    }

    index.entries.push({
      ingestKey,
      recordCount: records.length,
      ingestedAt: new Date().toISOString(),
    });

    await this.writeIndex(dir, index);

    return {
      workspaceId,
      ingestKey,
      recordCount: records.length,
      deduped: false,
    };
  }

  async readRecords(workspaceId: string): Promise<NormalizedRecord[]> {
    const dir = this.workspaceDir(workspaceId);
    const ndjsonPath = path.join(dir, 'normalized-records.ndjson');

    let raw: string;
    try {
      raw = await readFile(ndjsonPath, 'utf8');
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

  async listWorkspaces(): Promise<string[]> {
    const { readdir } = await import('node:fs/promises');
    try {
      const entries = await readdir(this.dataRoot, { withFileTypes: true });
      return entries.filter((e) => e.isDirectory()).map((e) => e.name);
    } catch {
      return [];
    }
  }
}
