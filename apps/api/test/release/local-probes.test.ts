import { env } from 'cloudflare:workers';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { newClient, ORIGIN, performSetup, SETUP_TOKEN, type Client } from '../auth/helpers';
import {
  all,
  applyCoreSchema,
  applyCurrentSchema,
  applyDecisionMigration,
  applyExecutionMigration,
  applyIndexAlignmentMigration,
  applyLifeMigration,
  applyMilestonesMigration,
  applyPlanningMigration,
  applyReviewsMigration,
  AREA_ID,
  executeSql,
  first,
  indexNames,
  insertUser,
  resetDatabase,
  run,
  testDb,
  USER_ID,
} from '../db/helpers';

const GOAL_ID = '019a0000-0000-7000-8000-000000000001';
const OPERATION_ID = '019a0000-0000-7000-8000-000000000002';
const REQUEST_HASH = 'a'.repeat(64);

interface Counter {
  prepares: number;
  batches: number;
  batchSize: number;
  execs: number;
}

/** Proxy somente de teste: conta statements sem alterar código de produção. */
function trackedEnv(counter: Counter) {
  const database = testDb();
  const trackedDb = new Proxy(database, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === 'prepare') {
        return (...args: unknown[]) => {
          counter.prepares += 1;
          return (value as (...inner: unknown[]) => unknown).apply(target, args);
        };
      }
      if (property === 'batch') {
        return (...args: unknown[]) => {
          counter.batches += 1;
          const statements = args[0];
          counter.batchSize += Array.isArray(statements) ? statements.length : 0;
          return (value as (...inner: unknown[]) => unknown).apply(target, args);
        };
      }
      if (property === 'exec') {
        return (...args: unknown[]) => {
          counter.execs += 1;
          return (value as (...inner: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { ...env, DB: trackedDb };
}

async function measuredRequest(
  client: Client,
  path: string,
  init: RequestInit = {},
): Promise<Counter & { status: number; latencyMs: number }> {
  const counter: Counter = { prepares: 0, batches: 0, batchSize: 0, execs: 0 };
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  headers.set('Origin', ORIGIN);
  headers.set('CF-Connecting-IP', '203.0.113.10');
  headers.set('User-Agent', 'Mozilla/5.0');
  if (Object.keys(client.cookies).length > 0) {
    headers.set(
      'Cookie',
      Object.entries(client.cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
    );
  }
  if (init.method !== undefined && !['GET', 'HEAD'].includes(init.method)) {
    headers.set('X-CSRF-Token', client.csrf);
  }
  const start = performance.now();
  const response = await app.request(
    `https://personal-os.test/api/v1${path}`,
    { ...init, headers },
    trackedEnv(counter),
  );
  const latencyMs = performance.now() - start;
  return { ...counter, status: response.status, latencyMs };
}

async function count(table: string): Promise<number> {
  const row = await first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
  return row.n;
}

describe('sonda local de carga sintética — não é medição de produção', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  }, 30_000);

  it('mantém o orçamento por requisição sob oito leituras concorrentes', async () => {
    const cases: ReadonlyArray<readonly [string, number]> = [
      ['/planning/dashboard', 5],
      ['/intelligence/dashboard', 5],
    ];

    for (const [path, budget] of cases) {
      const results = await Promise.all(
        Array.from({ length: 8 }, () => measuredRequest(client, path)),
      );
      for (const result of results) {
        expect(result.status, path).toBe(200);
        expect(result.prepares + result.batchSize, path).toBeLessThanOrEqual(budget);
        expect(result.batches, path).toBeLessThanOrEqual(1);
        expect(result.execs, path).toBe(0);
      }
      const latencies = results.map((result) => result.latencyMs).sort((a, b) => a - b);
      // Evidência local agregada: nenhum dado pessoal e nenhuma afirmação de p95 em produção.
      console.info(
        JSON.stringify({
          event: 'local_synthetic_probe',
          scope: 'test_only',
          path,
          concurrency: 8,
          latencyMinMs: Math.round(latencies[0] ?? 0),
          latencyMaxMs: Math.round(latencies[latencies.length - 1] ?? 0),
          maxStatements: Math.max(...results.map((r) => r.prepares + r.batchSize)),
        }),
      );
    }
  });

  it('não cobra cota de limite em health, CSRF nem em rota não registrada', async () => {
    const anonymous = await newClient();
    const before = await count('rate_limits');
    const health = await measuredRequest(anonymous, '/health');
    const csrf = await measuredRequest(anonymous, '/auth/csrf');
    const missing = await measuredRequest(anonymous, '/nao-existe');

    // Health faz uma sonda D1 explícita; as demais não podem emitir statements.
    expect(health.prepares).toBe(1);
    expect(health.batchSize).toBe(0);
    expect(csrf.prepares).toBe(0);
    expect(missing.prepares).toBe(0);
    expect(await count('rate_limits')).toBe(before);
  });

  it('limita requisições concorrentes de setup e recupera com outra origem', async () => {
    const anonymous = await newClient('203.0.113.44');
    const statuses = await Promise.all(
      Array.from({ length: 11 }, () =>
        anonymous.request('/auth/setup/options', {
          method: 'POST',
          json: {},
          headers: { 'X-Setup-Token': SETUP_TOKEN },
        }),
      ),
    ).then((responses) => responses.map((response) => response.status));
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
    expect(statuses.filter((status) => status !== 429)).toHaveLength(10);

    // A sessão já autenticada está em outro escopo de limite; a regra não vaza
    // para o usuário depois de um bloqueio por IP.
    const recovered = await client.request('/goals/dashboard');
    expect(recovered.status).toBe(200);
  });
});

describe('D1 indisponível em ambiente isolado', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  }, 30_000);

  it('falha fechada e volta a responder quando o banco é restabelecido', async () => {
    const brokenDb = new Proxy(testDb(), {
      get(target, property) {
        if (['prepare', 'batch', 'exec'].includes(String(property))) {
          return () => {
            throw new Error('D1_INDISPONIVEL_SOMENTE_LOCAL');
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const brokenEnv = { ...env, DB: brokenDb };
    const url = 'https://personal-os.test/api/v1';

    const health = await app.request(`${url}/health`, {}, brokenEnv);
    expect(health.status).toBe(503);
    expect((await health.json()) as { db: string }).toMatchObject({ db: 'unavailable' });

    const cookie = Object.entries(client.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    const protectedRoute = await app.request(
      `${url}/goals/dashboard`,
      { headers: { Cookie: cookie, Origin: ORIGIN } },
      brokenEnv,
    );
    expect(protectedRoute.status).toBeGreaterThanOrEqual(500);
    const body = await protectedRoute.text();
    expect(body).not.toContain('D1_INDISPONIVEL_SOMENTE_LOCAL');

    const recovered = await client.request('/goals/dashboard');
    expect(recovered.status).toBe(200);
  });
});

describe('simulação local de atualização 0003 → 0010', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('preserva fatos durante interrupção entre 0005 e 0006 e conclui a sequência', async () => {
    await applyCoreSchema();
    await executeSql(seedSql);
    await insertUser(USER_ID);
    await run(
      'INSERT INTO goals (id, area_id, title, horizon, status, source_id) VALUES (?, ?, ?, ?, ?, ?)',
      GOAL_ID,
      AREA_ID,
      'Objetivo sintético da simulação',
      'short',
      'active',
      'src_manual',
    );
    await run(
      'INSERT INTO idempotency_key_reservations (key, operation_id, request_hash) VALUES (?, ?, ?)',
      'chave-local',
      OPERATION_ID,
      REQUEST_HASH,
    );
    await run(
      'INSERT INTO operation_results (key, operation_id, request_hash, status_code, body_json) VALUES (?, ?, ?, ?, ?)',
      'chave-local',
      OPERATION_ID,
      REQUEST_HASH,
      201,
      JSON.stringify({ data: { id: GOAL_ID } }),
    );

    const before = {
      goals: await count('goals'),
      reservations: await count('idempotency_key_reservations'),
      results: await count('operation_results'),
      audit: await count('audit_log'),
    };
    expect(before.goals).toBe(1);
    expect(before.reservations).toBe(1);
    expect(before.results).toBe(1);

    await applyMilestonesMigration();
    await applyExecutionMigration();

    // Consultas que uma versão anterior da aplicação poderia emitir continuam válidas.
    const legacyRows = await all<{ id: string; title: string; version: number }>(
      'SELECT id, title, version FROM goals WHERE area_id = ?',
      AREA_ID,
    );
    expect(legacyRows).toHaveLength(1);
    expect(legacyRows[0]?.id).toBe(GOAL_ID);

    await applyReviewsMigration();
    await applyPlanningMigration();
    await applyLifeMigration();
    await applyDecisionMigration();
    await applyIndexAlignmentMigration();

    expect(await count('goals')).toBe(before.goals);
    expect(await count('idempotency_key_reservations')).toBe(before.reservations);
    expect(await count('operation_results')).toBe(before.results);
    expect(await count('audit_log')).toBe(before.audit);
    expect(await indexNames('life_import_batches')).toContain('idx_life_import_batches_source_id');
    expect(await indexNames('audit_log')).toContain('idx_audit_request_entity');
    await expect(
      run('DELETE FROM operation_results WHERE key = ?', 'chave-local'),
    ).rejects.toThrow();
  });

  it('não permite que o código atual opere silenciosamente sobre o schema 0003', async () => {
    await applyCoreSchema();
    await executeSql(seedSql);
    await run(
      'INSERT INTO goals (id, area_id, title, horizon, status, source_id) VALUES (?, ?, ?, ?, ?, ?)',
      GOAL_ID,
      AREA_ID,
      'Objetivo sintético da simulação',
      'short',
      'active',
      'src_manual',
    );
    const client = await performSetup();
    const response = await client.client.request('/goals/dashboard');
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(await count('goals')).toBe(1);
  });
});
