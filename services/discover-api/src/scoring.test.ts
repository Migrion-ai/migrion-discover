import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { scoreRecords, scoreWorkspace } from './scoring';
import type { NormalizedRecord } from './csv-ingest';

function makeRecord(overrides: Partial<NormalizedRecord> = {}): NormalizedRecord {
  return {
    serviceName: 'svc',
    endpoint: '/foo',
    method: 'GET',
    ownerTeam: 'team-a',
    environment: 'prod',
    sourceRow: 1,
    ...overrides
  };
}

test('scoreRecords: endpoint count drives score', () => {
  const records: NormalizedRecord[] = [
    makeRecord({ serviceName: 'big', endpoint: '/a', method: 'GET' }),
    makeRecord({ serviceName: 'big', endpoint: '/b', method: 'GET' }),
    makeRecord({ serviceName: 'big', endpoint: '/c', method: 'GET' }),
    makeRecord({ serviceName: 'small', endpoint: '/x', method: 'GET' })
  ];

  const results = scoreRecords(records);

  assert.equal(results[0].serviceName, 'big');
  assert.equal(results[0].endpointCount, 3);
  assert.equal(results[1].serviceName, 'small');
  assert.equal(results[1].endpointCount, 1);
});

test('scoreRecords: missing owner_team adds 5 per missing record', () => {
  const records: NormalizedRecord[] = [
    makeRecord({ serviceName: 'risky', ownerTeam: '' }),
    makeRecord({ serviceName: 'risky', endpoint: '/b', ownerTeam: '' }),
    makeRecord({ serviceName: 'safe', ownerTeam: 'team-x' })
  ];

  const results = scoreRecords(records);
  const risky = results.find((r) => r.serviceName === 'risky')!;
  const safe = results.find((r) => r.serviceName === 'safe')!;

  assert.equal(risky.missingOwnerTeamCount, 2);
  // endpointCount=2 (/foo + /b), missingOwnerTeam=2*5=10, envOnlyProd=10 => 22
  assert.equal(risky.score, 22);
  // endpointCount=1, no missing, envOnlyProd=10 => 11
  assert.equal(safe.score, 11);
});

test('scoreRecords: envOnlyProd adds 10 when all environments are prod', () => {
  const records: NormalizedRecord[] = [
    makeRecord({ serviceName: 'prod-only', environment: 'prod' }),
    makeRecord({ serviceName: 'multi-env', environment: 'prod' }),
    makeRecord({ serviceName: 'multi-env', endpoint: '/b', environment: 'staging' })
  ];

  const results = scoreRecords(records);
  const prodOnly = results.find((r) => r.serviceName === 'prod-only')!;
  const multiEnv = results.find((r) => r.serviceName === 'multi-env')!;

  assert.equal(prodOnly.envOnlyProd, true);
  assert.equal(multiEnv.envOnlyProd, false);
  assert.ok(prodOnly.score > multiEnv.score - prodOnly.endpointCount + multiEnv.endpointCount);
});

test('scoreRecords: ranked highest score first, ties broken by service name', () => {
  const records: NormalizedRecord[] = [
    makeRecord({ serviceName: 'zzz', endpoint: '/a' }),
    makeRecord({ serviceName: 'aaa', endpoint: '/a' })
  ];

  const results = scoreRecords(records);
  assert.equal(results[0].serviceName, 'aaa');
  assert.equal(results[1].serviceName, 'zzz');
});

test('scoreRecords: same method+endpoint across records counts as one endpoint', () => {
  const records: NormalizedRecord[] = [
    makeRecord({ serviceName: 'svc', endpoint: '/foo', method: 'GET' }),
    makeRecord({ serviceName: 'svc', endpoint: '/foo', method: 'GET' }),
    makeRecord({ serviceName: 'svc', endpoint: '/foo', method: 'POST' })
  ];

  const results = scoreRecords(records);
  assert.equal(results[0].endpointCount, 2);
});

test('scoreRecords: empty input returns empty array', () => {
  assert.deepEqual(scoreRecords([]), []);
});

test('scoreWorkspace: returns empty array when file does not exist', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'scoring-test-'));
  const results = await scoreWorkspace('no-such-workspace', rootDir);
  assert.deepEqual(results, []);
});

test('scoreWorkspace: reads and scores records from NDJSON file', async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'scoring-test-'));
  const wsDir = path.join(rootDir, 'ws1');
  await mkdir(wsDir, { recursive: true });

  const records: NormalizedRecord[] = [
    makeRecord({ serviceName: 'alpha', endpoint: '/a', ownerTeam: '', environment: 'prod' }),
    makeRecord({ serviceName: 'alpha', endpoint: '/b', ownerTeam: 'team-x', environment: 'prod' }),
    makeRecord({ serviceName: 'beta', endpoint: '/z', ownerTeam: 'team-y', environment: 'prod' })
  ];

  const ndjson = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  await writeFile(path.join(wsDir, 'normalized-records.ndjson'), ndjson, 'utf8');

  const results = await scoreWorkspace('ws1', rootDir);

  assert.equal(results.length, 2);
  // alpha: 2 endpoints + 1 missing owner_team*5 + envOnlyProd*10 = 17
  // beta: 1 endpoint + 0 missing + envOnlyProd*10 = 11
  assert.equal(results[0].serviceName, 'alpha');
  assert.equal(results[0].score, 17);
  assert.equal(results[1].serviceName, 'beta');
  assert.equal(results[1].score, 11);
});
