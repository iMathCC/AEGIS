import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { classifyDataStoreFailure } from '../../src/middleware/error';
import { dataStoreFailureFields } from '../../src/middleware/observability';
import { applyCurrentSchema, resetDatabase, testDb } from '../db/helpers';
import { ORIGIN, performSetup, testEnv, type Client } from '../auth/helpers';

const SECRET = 'D1_SECRET_SQL_token=abc123';

function brokenDbWith(error: Error): D1Database {
  return new Proxy(testDb(), {
    get(target, property, receiver) {
      if (property === 'prepare') {
        return () => {
          throw error;
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function d1Error(message: string, name = 'D1_ERROR'): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe('diagnóstico de falhas do D1', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    client = (await performSetup()).client;
  }, 30_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('classifica categorias sem expor a mensagem', () => {
    expect(classifyDataStoreFailure(d1Error('D1_ERROR: unavailable'))).toBe('unavailable');
    expect(classifyDataStoreFailure(d1Error('UNIQUE constraint failed: users.id'))).toBe(
      'constraint',
    );
    expect(classifyDataStoreFailure(d1Error('query timed out'))).toBe('unavailable');
    expect(classifyDataStoreFailure(new Error('falha genérica'))).toBeNull();
    expect(classifyDataStoreFailure('texto')).toBeNull();
  });

  it('registra apenas campos permitidos no diagnóstico interno', () => {
    const fields = dataStoreFailureFields({
      requestId: 'req_1',
      path: '/api/v1/goals/dashboard?token=SEGREDO',
      status: 503,
      code: 'DEPENDENCY_UNAVAILABLE',
      category: 'unavailable',
      errorName: 'D1_ERROR',
    });
    expect(fields).toMatchObject({
      event: 'data_store_failure',
      category: 'unavailable',
      errorName: 'D1_ERROR',
      path: '/api/v1/goals/dashboard',
    });
    expect(JSON.stringify(fields)).not.toContain('SEGREDO');
  });

  it('responde 503 com requestId sem vazar SQL ou token', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cookie = Object.entries(client.cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    const response = await app.request(
      'https://personal-os.test/api/v1/goals/dashboard',
      { headers: { Cookie: cookie, Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.10' } },
      { ...testEnv(), DB: brokenDbWith(d1Error(`D1_ERROR: SELECT * FROM users -- ${SECRET}`)) },
    );

    expect(response.status).toBe(503);
    const body = await response.text();
    const parsed = JSON.parse(body) as {
      error: { code: string; requestId: string; message: string };
    };
    expect(parsed.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(parsed.error.requestId).toMatch(/^req_/);
    expect(body).not.toContain(SECRET);
    expect(body).not.toContain('SELECT');

    const diagnostics = logs.mock.calls
      .map((call) => String(call[0] ?? ''))
      .filter((line) => line.includes('data_store_failure'))
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      category: 'unavailable',
      errorName: 'D1_ERROR',
      requestId: parsed.error.requestId,
    });
    expect(JSON.stringify(diagnostics[0])).not.toContain(SECRET);
  });

  it('distingue conflito, indisponibilidade e erro inesperado', async () => {
    const cookie = Object.entries(client.cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    const headers = { Cookie: cookie, Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.10' };
    const url = 'https://personal-os.test/api/v1/goals/dashboard';

    const constraint = await app.request(
      url,
      { headers },
      {
        ...testEnv(),
        DB: brokenDbWith(d1Error(`UNIQUE constraint failed -- ${SECRET}`)),
      },
    );
    expect(constraint.status).toBe(409);
    expect(await constraint.json()).toMatchObject({ error: { code: 'CONFLICT' } });

    const timeout = await app.request(
      url,
      { headers },
      {
        ...testEnv(),
        DB: brokenDbWith(d1Error('database is locked')),
      },
    );
    expect(timeout.status).toBe(503);

    const unexpected = await app.request(
      url,
      { headers },
      {
        ...testEnv(),
        DB: brokenDbWith(new Error(`erro inesperado ${SECRET}`)),
      },
    );
    expect(unexpected.status).toBe(500);
    const body = await unexpected.text();
    expect(body).toContain('INTERNAL_ERROR');
    expect(body).not.toContain(SECRET);
  });
});
