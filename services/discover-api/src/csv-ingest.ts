import { createHash } from 'node:crypto';

export interface NormalizedRecord {
  serviceName: string;
  endpoint: string;
  method: string;
  ownerTeam: string;
  environment: string;
  sourceRow: number;
  source?: 'csv' | 'repo';
}

export interface CsvIngestResult {
  records: NormalizedRecord[];
  errors: string[];
  ingestKey: string;
  rawRows: number;
}

const COLUMN_ALIASES: Record<string, string> = {
  service_name: 'serviceName',
  service: 'serviceName',
  name: 'serviceName',
  path: 'endpoint',
  route: 'endpoint',
  http_method: 'method',
  owner: 'ownerTeam',
  owner_team: 'ownerTeam',
  team: 'ownerTeam',
  env: 'environment',
  environment: 'environment',
};

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeader(raw: string): string {
  const lower = raw.toLowerCase().replace(/\s+/g, '_');
  return COLUMN_ALIASES[lower] ?? lower;
}

export function parseAndNormalizeCsv(csv: string): CsvIngestResult {
  const hash = createHash('sha256').update(csv).digest('hex');
  const ingestKey = hash;

  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { records: [], errors: ['CSV is empty'], ingestKey, rawRows: 0 };
  }

  const headers = parseCsvLine(lines[0]).map(normalizeHeader);
  const rawRows = lines.length - 1;

  const requiredFields = ['serviceName', 'endpoint', 'method'];
  const missingRequired = requiredFields.filter((f) => !headers.includes(f));
  if (missingRequired.length > 0) {
    return {
      records: [],
      errors: [`Missing required columns: ${missingRequired.join(', ')}`],
      ingestKey,
      rawRows,
    };
  }

  const records: NormalizedRecord[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });

    if (!row['serviceName'] || !row['endpoint'] || !row['method']) {
      errors.push(`Row ${i}: missing required field(s)`);
      continue;
    }

    records.push({
      serviceName: row['serviceName'],
      endpoint: row['endpoint'],
      method: row['method'].toUpperCase(),
      ownerTeam: row['ownerTeam'] ?? '',
      environment: row['environment'] ?? 'prod',
      sourceRow: i,
      source: 'csv',
    });
  }

  return { records, errors, ingestKey, rawRows };
}
