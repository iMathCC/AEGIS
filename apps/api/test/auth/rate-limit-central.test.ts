import { claimRateLimitSlot, createDb } from '@personal-os/db';
import { RATE_LIMIT_RULES, windowStartFor } from '@personal-os/domain';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { newClient, performSetup, testDb } from './helpers';

beforeEach(async () => {
  await resetDatabase();
  await applyCurrentSchema();
});

describe('rate limit central', () => {
  it('não consome cota em health, CSRF ou rota não registrada', async () => {
    const client = await newClient();
    const before = await all<{ key: string }>('SELECT key FROM rate_limits');

    for (let index = 0; index < 10; index += 1) {
      expect((await client.request('/health')).status).toBe(200);
      expect((await client.request('/nao-existe')).status).toBe(404);
      await client.refreshCsrf();
    }

    const after = await all<{ key: string }>('SELECT key FROM rate_limits');
    expect(after).toEqual(before);
  });

  it('requisição anônima a rota protegida responde 401 sem gravar no D1', async () => {
    const client = await newClient();
    const before = await all<{ key: string }>('SELECT key FROM rate_limits');

    for (let index = 0; index < 5; index += 1) {
      expect((await client.request('/tasks')).status).toBe(401);
      expect((await client.request('/weekly-plan')).status).toBe(401);
      expect((await client.request('/export/manifest')).status).toBe(401);
    }

    expect(await all<{ key: string }>('SELECT key FROM rate_limits')).toEqual(before);
  });

  it('chave já negada na janela não volta a gravar no D1', async () => {
    const client = await newClient();
    const limit = RATE_LIMIT_RULES.loginOptions.limit;
    const statuses: number[] = [];
    for (let index = 0; index < limit + 8; index += 1) {
      statuses.push(
        (await client.request('/auth/login/options', { method: 'POST', json: {} })).status,
      );
    }
    expect(statuses.slice(limit).every((status) => status === 429)).toBe(true);

    const rows = await all<{ count: number }>(
      "SELECT count FROM rate_limits WHERE key LIKE 'login:options:%'",
    );
    expect(rows).toHaveLength(1);
    // Contador para na primeira negação; as demais foram recusadas sem escrita.
    expect(rows[0]?.count).toBeLessThanOrEqual(limit + 1);
  });

  it('usa o usuário autenticado sem gravar contador de falhas', async () => {
    const setup = await performSetup();
    expect((await setup.client.request('/auth/me')).status).toBe(200);

    const reads = await all<{ key: string; count: number }>(
      "SELECT key, count FROM rate_limits WHERE key LIKE 'auth:read:%'",
    );
    expect(reads).toHaveLength(1);
    expect(reads[0]?.key).toContain(setup.userId);
    expect(reads[0]?.count).toBe(1);

    const failures = await all<{ key: string }>(
      "SELECT key FROM rate_limits WHERE key LIKE 'failure:%'",
    );
    expect(failures).toEqual([]);
  });

  it('usa o usuário autenticado em mutações', async () => {
    const setup = await performSetup();
    expect(
      (await setup.client.request('/auth/logout-all', { method: 'POST', json: {} })).status,
    ).toBe(200);

    // D55.4: logout-all tem limite específico de gerenciamento de sessão.
    const writes = await all<{ key: string; count: number }>(
      "SELECT key, count FROM rate_limits WHERE key LIKE 'session:manage:%'",
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]?.key).toContain(setup.userId);
    expect(writes[0]?.count).toBe(1);
  });

  it('concede no máximo o limite em reservas concorrentes', async () => {
    const db = createDb(testDb());
    const input = {
      key: 'test:concurrent',
      failureKey: 'failure:test:concurrent',
      windowStart: '2026-11-22T00:00:00.000Z',
      expiresAt: '2026-11-22T00:15:00.000Z',
      limit: 3,
      failureLimit: null,
    };

    const results = await Promise.all(
      Array.from({ length: 12 }, () => claimRateLimitSlot(db, input)),
    );
    expect(results.filter((allowed) => allowed)).toHaveLength(3);
  });

  it('permite requests dentro do limite em observations e adaptation', async () => {
    const setup = await performSetup();
    const obsRes = await setup.client.request('/observations');
    expect(obsRes.status).toBeLessThan(400);
    expect(obsRes.status).not.toBe(429);

    const adaptRes = await setup.client.request('/adaptation/dashboard');
    expect(adaptRes.status).toBeLessThan(400);
    expect(adaptRes.status).not.toBe(429);

    const reads = await all<{ key: string; count: number }>(
      "SELECT key, count FROM rate_limits WHERE key LIKE 'auth:read:%'",
    );
    const userRead = reads.find((r) => r.key.includes(setup.userId));
    expect(userRead).toBeDefined();
    expect(userRead!.count).toBeGreaterThanOrEqual(2);
  });

  it('aplica rate limit central em observations (leitura e escrita)', async () => {
    const setup = await performSetup();
    const readRule = RATE_LIMIT_RULES.authenticatedRead;
    const writeRule = RATE_LIMIT_RULES.authenticatedWrite;
    const now = Date.now();
    const readWindow = windowStartFor(now, readRule.windowMs);
    const writeWindow = windowStartFor(now, writeRule.windowMs);
    const readExpires = new Date(readWindow + readRule.windowMs).toISOString();
    const writeExpires = new Date(writeWindow + writeRule.windowMs).toISOString();
    const readWindowIso = new Date(readWindow).toISOString();
    const writeWindowIso = new Date(writeWindow).toISOString();

    await executeSql(
      `INSERT OR REPLACE INTO rate_limits (key, window_start, count, expires_at)
       VALUES ('auth:read:${setup.userId}', '${readWindowIso}', ${readRule.limit}, '${readExpires}')`,
    );
    await executeSql(
      `INSERT OR REPLACE INTO rate_limits (key, window_start, count, expires_at)
       VALUES ('auth:write:${setup.userId}', '${writeWindowIso}', ${writeRule.limit}, '${writeExpires}')`,
    );

    const readRes = await setup.client.request('/observations');
    expect(readRes.status).toBe(429);
    expect(readRes.headers.get('Retry-After')).toBeTruthy();

    const writeRes = await setup.client.request('/observations', {
      method: 'POST',
      json: {
        kind: 'executed',
        title: 'x',
        observedAt: '2026-11-10T12:00:00.000Z',
        timezone: 'UTC',
      },
    });
    expect(writeRes.status).toBe(429);
  });

  it('aplica rate limit central em adaptation (leitura)', async () => {
    const setup = await performSetup();
    const readRule = RATE_LIMIT_RULES.authenticatedRead;
    const now = Date.now();
    const readWindow = windowStartFor(now, readRule.windowMs);
    const readExpires = new Date(readWindow + readRule.windowMs).toISOString();
    const readWindowIso = new Date(readWindow).toISOString();

    await executeSql(
      `INSERT OR REPLACE INTO rate_limits (key, window_start, count, expires_at)
       VALUES ('auth:read:${setup.userId}', '${readWindowIso}', ${readRule.limit}, '${readExpires}')`,
    );

    const readRes = await setup.client.request('/adaptation/decisions');
    expect(readRes.status).toBe(429);
    expect(readRes.headers.get('Retry-After')).toBeTruthy();
  });

  it('D55.4: aplica limites específicos em endpoints sensíveis de auth', async () => {
    const setup = await performSetup();
    const now = Date.now();

    async function saturate(op: keyof typeof RATE_LIMIT_RULES, keyPrefix: string) {
      const rule = RATE_LIMIT_RULES[op];
      const ws = windowStartFor(now, rule.windowMs);
      await executeSql(
        `INSERT OR REPLACE INTO rate_limits (key, window_start, count, expires_at)
         VALUES ('${keyPrefix}:${setup.userId}', '${new Date(ws).toISOString()}', ${rule.limit}, '${new Date(ws + rule.windowMs).toISOString()}')`,
      );
    }

    await saturate('reauthVerify', 'reauth:verify');
    const reauth = await setup.client.request('/auth/reauth/verify', {
      method: 'POST',
      json: { challengeId: '00000000-0000-0000-0000-000000000000', credential: {} },
    });
    expect(reauth.status).toBe(429);
    expect(reauth.headers.get('Retry-After')).toBeTruthy();

    await saturate('passkeyAdd', 'passkey:add');
    const add = await setup.client.request('/auth/passkeys/add/options', {
      method: 'POST',
      json: {},
    });
    expect(add.status).toBe(429);

    await saturate('recoveryRegenerate', 'recovery:regenerate');
    const regen = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    expect(regen.status).toBe(429);
  });
});

describe('rate limit: falha fechada quando o D1 não responde', () => {
  it('não libera a requisição se o limite não pôde ser registrado (503, nunca 200)', async () => {
    const client = await newClient();
    const db = testDb();
    const original = db.batch.bind(db);
    let broken = true;
    db.batch = (async (...args: Parameters<typeof db.batch>) => {
      if (broken) throw new Error('D1_ERROR: segredo-interno-do-driver');
      return original(...args);
    }) as typeof db.batch;
    try {
      const response = await client.request('/auth/login/options', { method: 'POST', json: {} });
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(text).not.toContain('segredo-interno-do-driver');
      expect(text).toContain('DEPENDENCY_UNAVAILABLE');
    } finally {
      broken = false;
      db.batch = original as typeof db.batch;
    }
    const recovered = await client.request('/auth/login/options', { method: 'POST', json: {} });
    expect(recovered.status).toBe(200);
  });
});
