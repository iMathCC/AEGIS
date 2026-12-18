import { sql } from 'drizzle-orm';
import { canonicalIdempotencyKey } from '@personal-os/domain';
import { createDb, newId } from '@personal-os/db';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { executeIdempotent, requestFingerprint } from '../../src/modules/operations/idempotency';
import { all, applyCurrentSchema, executeSql, resetDatabase, testDb } from '../db/helpers';
import { ORIGIN, performSetup, testEnv, type Client } from '../auth/helpers';
import seedSql from '../../../../packages/db/src/seed.sql?raw';

const PATH = '/api/v1/studies/sessions';

function failingBatchOnce(db: D1Database): D1Database {
  let shouldFail = true;
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property === 'batch' && shouldFail) {
        return () => {
          shouldFail = false;
          throw new Error('FALHA_LOCAL_NO_LOTE');
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

async function requestWithDb(
  client: Client,
  db: D1Database,
  key: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const headers = new Headers({
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    'CF-Connecting-IP': '203.0.113.10',
    'Idempotency-Key': key,
    'X-CSRF-Token': client.csrf,
    Cookie: Object.entries(client.cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
  });
  return app.request(
    `https://personal-os.test${PATH}`,
    { method: 'POST', headers, body: JSON.stringify(body) },
    { ...testEnv(), DB: db },
  );
}

describe('integridade transacional da idempotência', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  }, 30_000);

  it('falha no lote não deixa reserva, resultado nem efeito colateral; repetição executa uma vez', async () => {
    const brokenDb = failingBatchOnce(testDb());
    const payload = {
      topic: 'Recuperação após falha',
      startedAt: '2026-11-21T02:30:00.000Z',
      timezone: 'UTC',
      durationMinutes: 30,
    };

    const failed = await requestWithDb(client, brokenDb, 'recuperacao-1', payload);
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(await failed.text()).not.toContain('FALHA_LOCAL_NO_LOTE');
    expect(await all<{ key: string }>('SELECT key FROM idempotency_key_reservations')).toEqual([]);
    expect(await all<{ key: string }>('SELECT key FROM operation_results')).toEqual([]);
    expect(await all<{ id: string }>('SELECT id FROM study_sessions')).toEqual([]);

    const retried = await requestWithDb(client, testDb(), 'recuperacao-1', payload);
    expect(retried.status).toBe(201);
    expect(retried.headers.get('Idempotent-Replayed')).toBeNull();
    expect(await all<{ key: string }>('SELECT key FROM idempotency_key_reservations')).toHaveLength(
      1,
    );
    expect(await all<{ key: string }>('SELECT key FROM operation_results')).toHaveLength(1);
    expect(await all<{ id: string }>('SELECT id FROM study_sessions')).toHaveLength(1);
    expect(
      await all<{ id: string }>("SELECT id FROM audit_log WHERE entity_type = 'study_session'"),
    ).toHaveLength(1);
  });

  it('rejeita payload divergente sem apagar o resultado original', async () => {
    const payload = {
      topic: 'Tópico original',
      startedAt: '2026-11-21T02:30:00.000Z',
      timezone: 'UTC',
      durationMinutes: 30,
    };
    const first = await requestWithDb(client, testDb(), 'hash-divergente', payload);
    expect(first.status).toBe(201);
    const original = await first.text();

    const different = await requestWithDb(client, testDb(), 'hash-divergente', {
      ...payload,
      topic: 'Tópico substituto',
    });
    expect(different.status).toBe(409);

    const replay = await requestWithDb(client, testDb(), 'hash-divergente', payload);
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await replay.text()).toBe(original);
    expect(await all<{ id: string }>('SELECT id FROM study_sessions')).toHaveLength(1);
  });

  it('falha da mutação e da auditoria desfaz reserva e resultado no mesmo lote', async () => {
    const db = createDb(testDb());
    const base = {
      db,
      subject: '01a1fb52-074d-7043-a390-6e59235799d4',
      method: 'POST',
      path: PATH,
      query: '',
      rawBody: '{"probe":true}',
      now: '2026-11-23T12:00:00.000Z',
    };

    const invalidMutations = [
      sql`INSERT INTO courses (id, area_id, title, source_id) VALUES (${newId()}, 'area-inexistente', 'Curso', 'src_manual')`,
      sql`INSERT INTO audit_log (entity_type, entity_id, action, actor_type) VALUES ('goal', 'x', 'acao_invalida', 'system')`,
    ];
    for (const [index, statement] of invalidMutations.entries()) {
      await expect(
        executeIdempotent({ ...base, clientKey: `falha-interna-${index}` }, () => ({
          status: 201,
          bodyJson: '{"data":{}}',
          statements: [statement],
        })),
      ).rejects.toThrow();
      const key = canonicalIdempotencyKey(
        base.subject,
        base.method,
        PATH,
        `falha-interna-${index}`,
      );
      expect(
        await all<{ key: string }>(
          'SELECT key FROM idempotency_key_reservations WHERE key = ?',
          key,
        ),
      ).toEqual([]);
      expect(
        await all<{ key: string }>('SELECT key FROM operation_results WHERE key = ?', key),
      ).toEqual([]);
    }
  });

  it('recusa reserva órfã legada em vez de duplicar a mutação', async () => {
    const db = createDb(testDb());
    const clientKey = 'reserva-legada';
    const subject = '01a1fb52-074d-7043-a390-6e59235799d4';
    const key = canonicalIdempotencyKey(subject, 'POST', PATH, clientKey);
    const requestHash = await requestFingerprint({
      method: 'POST',
      path: PATH,
      query: '',
      rawBody: '{"legacy":true}',
    });
    await testDb()
      .prepare(
        'INSERT INTO idempotency_key_reservations (key, operation_id, request_hash) VALUES (?, ?, ?)',
      )
      .bind(key, newId(), requestHash)
      .run();

    await expect(
      executeIdempotent(
        {
          db,
          subject,
          method: 'POST',
          path: PATH,
          query: '',
          clientKey,
          rawBody: '{"legacy":true}',
          now: '2026-11-23T12:00:00.000Z',
        },
        () => ({ status: 201, bodyJson: '{"data":{}}', statements: [] }),
      ),
    ).rejects.toThrow(/em andamento/);
  });

  it('idade da reserva órfã não autoriza recuperação nem segunda mutação', async () => {
    const db = createDb(testDb());
    const clientKey = 'reserva-antiga';
    const subject = '01a1fb52-074d-7043-a390-6e59235799d4';
    const key = canonicalIdempotencyKey(subject, 'POST', PATH, clientKey);
    const requestHash = await requestFingerprint({
      method: 'POST',
      path: PATH,
      query: '',
      rawBody: '{"antiga":true}',
    });
    await testDb()
      .prepare(
        'INSERT INTO idempotency_key_reservations (key, operation_id, request_hash, created_at) VALUES (?, ?, ?, ?)',
      )
      .bind(key, newId(), requestHash, '2020-01-01T00:00:00.000Z')
      .run();

    await expect(
      executeIdempotent(
        {
          db,
          subject,
          method: 'POST',
          path: PATH,
          query: '',
          clientKey,
          rawBody: '{"antiga":true}',
          now: '2026-11-23T12:00:00.000Z',
        },
        () => ({ status: 201, bodyJson: '{"data":{}}', statements: [] }),
      ),
    ).rejects.toThrow(/em andamento/);
    expect(await all<{ key: string }>('SELECT key FROM operation_results')).toEqual([]);
    expect(await all<{ key: string }>('SELECT key FROM idempotency_key_reservations')).toHaveLength(
      1,
    );
  });

  it('duas requisições concorrentes com a mesma chave produzem um único efeito', async () => {
    const payload = {
      topic: 'Concorrência',
      startedAt: '2026-11-21T02:30:00.000Z',
      timezone: 'UTC',
      durationMinutes: 15,
    };
    const responses = await Promise.all([
      requestWithDb(client, testDb(), 'concorrente-integra', payload),
      requestWithDb(client, testDb(), 'concorrente-integra', payload),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(
      responses.some((response) => response.headers.get('Idempotent-Replayed') === 'true'),
    ).toBe(true);
    expect(await all<{ id: string }>('SELECT id FROM study_sessions')).toHaveLength(1);
    expect(await all<{ key: string }>('SELECT key FROM operation_results')).toHaveLength(1);
    expect(
      await all<{ id: string }>("SELECT id FROM audit_log WHERE entity_type = 'study_session'"),
    ).toHaveLength(1);
  }, 30_000);
});
