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

const COLUMN_ALIASES: Record<string, string[]> = {
  serviceName: ['service_name', 'service', 'servicename'],
  endpoint: ['endpoint', 'path', 'route', 'url'],
  method: ['method', 'http_method', 'verb'],
  ownerTeam: ['owner_team', 'owner', 'team', 'ownerteam'],
  environment: ['environment', 'env'],
};

function resolveHeader(raw: string): string {
  const lower = raw.toLowerCase().trim();
  for (const [canonical, aliases] of Object.entries(COLUMN_ALIASES)) {
    if (lower === canonical.toLowerCase() || aliases.includes(lower)) {
      return canonical;
    }
  }
  return lower;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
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
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseAndNormalizeCsv(csv: string): CsvIngestResult {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { records: [], errors: ['CSV is empty'], ingestKey: '', rawRows: 0 };
  }

  const headerRaw = parseCsvLine(lines[0]);
  const headers = headerRaw.map(resolveHeader);

  const errors: string[] = [];

  for (const required of ['serviceName', 'endpoint', 'method']) {
    if (!headers.includes(required)) {
      errors.push(`Missing required column: ${required}. Accepted aliases: ${COLUMN_ALIASES[required]?.join(', ') ?? required}`);
    }
  }

  if (errors.length > 0) {
    return { records: [], errors, ingestKey: '', rawRows: 0 };
  }

  const records: NormalizedRecord[] = [];
  const rowErrors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const row = parseCsvLine(lines[i]);
    const get = (col: string): string => {
      const idx = headers.indexOf(col);
      return idx >= 0 ? (row[idx] ?? '').trim() : '';
    };

    const serviceName = get('serviceName');
    const endpoint = get('endpoint');
    const method = get('method').toUpperCase();

    if (!serviceName) {
      rowErrors.push(`Row ${i + 1}: serviceName is required`);
      continue;
    }
    if (!endpoint) {
      rowErrors.push(`Row ${i + 1}: endpoint is required`);
      continue;
    }
    if (!method) {
      rowErrors.push(`Row ${i + 1}: method is required`);
      continue;
    }

    records.push({
      serviceName,
      endpoint,
      method,
      ownerTeam: get('ownerTeam'),
      environment: get('environment') || 'prod',
      sourceRow: i,
      source: 'csv',
    });
  }

  errors.push(...rowErrors);

  const ingestKey = createHash('sha256').update(csv).digest('hex');

  return { records, errors, ingestKey, rawRows: lines.length - 1 };
}
