type FieldType = 'string' | 'number' | 'boolean';

interface FieldSchema<T extends FieldType> {
  env: string;
  type: T;
  default: T extends 'string' ? string : T extends 'number' ? number : boolean;
}

type SchemaDefinition = Record<string, FieldSchema<FieldType>>;

type ResolvedConfig<S extends SchemaDefinition> = {
  [K in keyof S]: S[K]['type'] extends 'string'
    ? string
    : S[K]['type'] extends 'number'
      ? number
      : boolean;
};

export function loadConfig<S extends SchemaDefinition>(schema: S): ResolvedConfig<S> {
  const result: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(schema)) {
    const raw = process.env[field.env];

    if (raw === undefined || raw === '') {
      result[key] = field.default;
      continue;
    }

    if (field.type === 'number') {
      const parsed = Number(raw);
      if (Number.isNaN(parsed)) {
        throw new Error(`Config error: env var ${field.env} must be a number, got "${raw}"`);
      }
      result[key] = parsed;
    } else if (field.type === 'boolean') {
      result[key] = raw.toLowerCase() === 'true' || raw === '1';
    } else {
      result[key] = raw;
    }
  }

  return result as ResolvedConfig<S>;
}
