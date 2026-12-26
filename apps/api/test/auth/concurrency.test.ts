import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, executeSql } from '../db/helpers';
import {
  bodyOf,
  loginWith,
  newClient,
  performSetup,
  reauthWith,
  resetAuthDatabase,
} from './helpers';

beforeEach(async () => {
  await resetAuthDatabase();
});

interface LoginPayload {
  challengeId: string;
  credential: AuthenticationResponseJSON;
}

async function prepareLogin(
  client: Awaited<ReturnType<typeof newClient>>,
  authenticator: Awaited<ReturnType<typeof performSetup>>['authenticator'],
): Promise<LoginPayload> {
  const optionsResponse = await client.request('/auth/login/options', { method: 'POST', json: {} });
  expect(optionsResponse.status).toBe(200);
  const optionsBody = await bodyOf<{
    data: { challengeId: string; options: PublicKeyCredentialRequestOptionsJSON };
  }>(optionsResponse);
  return {
    challengeId: optionsBody.data.challengeId,
    credential: await authenticator.createAuthenticationResponse(optionsBody.data.options),
  };
}

describe('concorrência e atomicidade', () => {
  it('permite que apenas uma requisição consuma o mesmo challenge', async () => {
    const setup = await performSetup();
    const payload = await prepareLogin(setup.client, setup.authenticator);
    const first = await newClient('203.0.113.21');
    const second = await newClient('203.0.113.22');

    const results = await Promise.all([
      first.request('/auth/login/verify', { method: 'POST', json: payload }),
      second.request('/auth/login/verify', { method: 'POST', json: payload }),
    ]);
    const statuses = results.map((response) => response.status).sort();

    expect(statuses).toEqual([200, 409]);

    const challenge = await all<{ consumed_at: string | null }>(
      'SELECT consumed_at FROM auth_challenges WHERE id = ?',
      payload.challengeId,
    );
    expect(challenge[0]?.consumed_at).not.toBeNull();

    const audits = await all<{ entity_id: string; after_json: string | null }>(
      "SELECT entity_id, after_json FROM audit_log WHERE entity_type = 'challenge' AND entity_id = ? AND action = 'update'",
      payload.challengeId,
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.after_json).toContain('consumed');

    const sessions = await all<{ id: string }>(
      'SELECT id FROM sessions WHERE token_hash = ?',
      await sha256Of(clientToken(results)),
    );
    expect(sessions).toHaveLength(1);
  });

  it('permite que apenas uma requisição consuma o mesmo código de recuperação', async () => {
    const setup = await performSetup();
    const code = setup.recoveryCodes[0]!;
    const first = await newClient('203.0.113.31');
    const second = await newClient('203.0.113.32');

    const results = await Promise.all([
      first.request('/auth/recovery/verify', { method: 'POST', json: { code } }),
      second.request('/auth/recovery/verify', { method: 'POST', json: { code } }),
    ]);
    const statuses = results.map((response) => response.status).sort();

    expect(statuses).toEqual([200, 409]);

    const rows = await all<{ used_at: string | null }>(
      'SELECT used_at FROM recovery_codes WHERE used_at IS NOT NULL',
    );
    expect(rows).toHaveLength(1);

    const tokens = await all<{ id: string }>('SELECT id FROM recovery_tokens');
    expect(tokens).toHaveLength(1);

    const audits = await all<{ id: string }>(
      "SELECT id FROM audit_log WHERE entity_type = 'recovery_code' AND action = 'update'",
    );
    expect(audits).toHaveLength(1);
  });

  it('mantém no máximo 10 sessões ativas sob 14 logins concorrentes, com auditoria consistente', async () => {
    const setup = await performSetup();
    const clients = await Promise.all(
      Array.from({ length: 14 }, (_, index) => newClient(`203.0.113.${50 + index}`)),
    );

    // Preparação sequencial: o autenticador virtual incrementa o contador e
    // não é seguro compartilhá-lo entre chamadas simultâneas.
    const payloads: LoginPayload[] = [];
    for (const client of clients) {
      payloads.push(await prepareLogin(client, setup.authenticator));
    }

    const responses = await Promise.all(
      clients.map((client, index) =>
        client.request('/auth/login/verify', { method: 'POST', json: payloads[index] }),
      ),
    );
    const successes = responses.filter((response) => response.status === 200).length;
    expect(successes).toBeGreaterThan(0);

    const active = await all<{ id: string }>(
      'SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NULL',
      setup.userId,
    );
    expect(active.length).toBeLessThanOrEqual(10);
    expect(active.length).toBe(10);

    const sessions = await all<{ id: string; revoked_at: string | null }>(
      'SELECT id, revoked_at FROM sessions WHERE user_id = ?',
      setup.userId,
    );
    const loginAudits = await all<{ after_json: string | null }>(
      "SELECT after_json FROM audit_log WHERE action = 'login' AND actor_id = ?",
      setup.userId,
    );

    // Cada login bem-sucedido cria uma sessão e exatamente um registro de auditoria.
    expect(sessions.length - 1).toBe(loginAudits.length);
    const sessionIds = loginAudits.map((row) => parseSessionId(row.after_json));
    expect(new Set(sessionIds).size).toBe(sessionIds.length);
    expect(sessionIds.every((id) => sessions.some((session) => session.id === id))).toBe(true);

    const revokeAudits = await all<{ entity_id: string }>(
      "SELECT entity_id FROM audit_log WHERE entity_type = 'session' AND action = 'session_revoke'",
    );
    expect(
      revokeAudits.every((audit) =>
        sessions.some((session) => session.id === audit.entity_id && session.revoked_at !== null),
      ),
    ).toBe(true);
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString();
}

/**
 * Troca as sessões do usuário por `count` sessões não revogadas com as datas
 * dadas. Dentro do grupo, a de índice 0 é a menos usada. Grupos vencidos vêm
 * antes dos ativos: o gatilho recusa qualquer inserção com 10 não vencidas.
 */
async function replaceSessions(
  userId: string,
  groups: Array<{ prefix: string; count: number; created: number; seen: number; expires: number }>,
): Promise<void> {
  await executeSql(`DELETE FROM sessions WHERE user_id = '${userId}'`);
  for (const { prefix, count, created, seen, expires } of groups) {
    for (let index = 0; index < count; index += 1) {
      const id = `${prefix}-${index}`;
      await executeSql(
        `INSERT INTO sessions (id, user_id, token_hash, created_at, last_seen_at, expires_at)
         VALUES ('${id}', '${userId}', '${await sha256Of(id)}', '${daysFromNow(created)}', '${daysFromNow(seen + index / 100)}', '${daysFromNow(expires)}')`,
      );
    }
  }
}

const EXPIRED = { prefix: 'expired', created: -91, seen: -2, expires: -1 };
const IDLE = { prefix: 'idle', created: -40, seen: -31, expires: 50 };
const ACTIVE = { prefix: 'active', created: -5, seen: -1, expires: 85 };

function unrevokedSessions(userId: string): Promise<Array<{ id: string }>> {
  return all<{ id: string }>(
    'SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NULL',
    userId,
  );
}

function revocationAudits(): Promise<Array<{ entity_id: string; actor_type: string }>> {
  return all<{ entity_id: string; actor_type: string }>(
    "SELECT entity_id, actor_type FROM audit_log WHERE entity_type = 'session' AND action = 'session_revoke' ORDER BY entity_id",
  );
}

describe('login com sessões não revogadas que já não valem', () => {
  it.each([
    ['vencidas', EXPIRED],
    ['inativas há mais de 30 dias', IDLE],
  ])('entra com 10 sessões %s e audita cada revogação', async (_label, group) => {
    const setup = await performSetup();
    await replaceSessions(setup.userId, [{ ...group, count: 10 }]);

    const response = await loginWith(await newClient('203.0.113.80'), setup.authenticator);
    expect(response.status).toBe(200);

    const remaining = await unrevokedSessions(setup.userId);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id.startsWith(group.prefix)).toBe(false);
    expect(await revocationAudits()).toEqual(
      Array.from({ length: 10 }, (_, index) => ({
        entity_id: `${group.prefix}-${index}`,
        actor_type: 'system',
      })),
    );
  });

  it('não encerra sessões ativas quando basta retirar as que não valem', async () => {
    const setup = await performSetup();
    await replaceSessions(setup.userId, [
      { ...EXPIRED, count: 3 },
      { ...IDLE, count: 2 },
      { ...ACTIVE, count: 5 },
    ]);

    const response = await loginWith(await newClient('203.0.113.81'), setup.authenticator);
    expect(response.status).toBe(200);

    const remaining = (await unrevokedSessions(setup.userId)).map((row) => row.id);
    expect(remaining).toHaveLength(6);
    expect(remaining.filter((id) => id.startsWith('active-'))).toHaveLength(5);
    expect((await revocationAudits()).map((row) => row.entity_id)).toEqual([
      'expired-0',
      'expired-1',
      'expired-2',
      'idle-0',
      'idle-1',
    ]);
  });

  it.each([
    {
      caso: '9 ativas e 1 vencida',
      groups: [
        { ...EXPIRED, count: 1 },
        { ...ACTIVE, count: 9 },
      ],
      revoked: ['expired-0'],
    },
    {
      caso: '9 ativas e 1 inativa',
      groups: [
        { ...IDLE, count: 1 },
        { ...ACTIVE, count: 9 },
      ],
      revoked: ['idle-0'],
    },
    {
      caso: '10 ativas e 1 vencida',
      groups: [
        { ...EXPIRED, count: 1 },
        { ...ACTIVE, count: 10 },
      ],
      revoked: ['active-0', 'expired-0'],
    },
  ])('com $caso, entra e revoga só o necessário', async ({ groups, revoked }) => {
    const setup = await performSetup();
    await replaceSessions(setup.userId, groups);

    const response = await loginWith(await newClient('203.0.113.82'), setup.authenticator);
    expect(response.status).toBe(200);

    const revokedRows = await all<{ id: string }>(
      'SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NOT NULL ORDER BY id',
      setup.userId,
    );
    expect(revokedRows.map((row) => row.id)).toEqual(revoked);
    expect((await revocationAudits()).map((row) => row.entity_id)).toEqual(revoked);
    expect(await unrevokedSessions(setup.userId)).toHaveLength(10);
  });

  it('audita cada revogação uma única vez sob logins concorrentes', async () => {
    const setup = await performSetup();
    await replaceSessions(setup.userId, [{ ...EXPIRED, count: 10 }]);
    const clients = await Promise.all(
      Array.from({ length: 4 }, (_, index) => newClient(`203.0.113.${90 + index}`)),
    );
    const payloads: LoginPayload[] = [];
    for (const client of clients) {
      payloads.push(await prepareLogin(client, setup.authenticator));
    }

    const responses = await Promise.all(
      clients.map((client, index) =>
        client.request('/auth/login/verify', { method: 'POST', json: payloads[index] }),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);

    expect(await unrevokedSessions(setup.userId)).toHaveLength(4);
    const audited = (await revocationAudits()).map((row) => row.entity_id);
    expect(audited).toHaveLength(10);
    expect(new Set(audited).size).toBe(10);
  });
});

function clientToken(results: Response[]): string {
  const winner = results.find((response) => response.status === 200);
  const cookie = winner?.headers
    .getSetCookie()
    .find((value) => value.startsWith('__Host-pos_session='));
  return cookie?.split(';')[0]?.split('=')[1] ?? '';
}

async function sha256Of(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function parseSessionId(afterJson: string | null): string {
  const parsed: unknown = JSON.parse(afterJson ?? '{}');
  if (typeof parsed !== 'object' || parsed === null || !('sessionId' in parsed)) {
    throw new Error('Auditoria de login sem ID de sessão.');
  }
  const sessionId = (parsed as { sessionId: unknown }).sessionId;
  if (typeof sessionId !== 'string') {
    throw new Error('Auditoria de login com ID de sessão inválido.');
  }
  return sessionId;
}

describe('rotação de recovery - concorrência e atomicidade', () => {
  it('duas tentativas simultâneas de prepare: apenas uma sucede', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const [a, b] = await Promise.all([
      setup.client.request('/auth/recovery/regenerate/prepare', { method: 'POST', json: {} }),
      setup.client.request('/auth/recovery/regenerate/prepare', { method: 'POST', json: {} }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    const rotations = await all<{ id: string }>(
      'SELECT id FROM recovery_code_rotations WHERE user_id = ? AND confirmed_at IS NULL AND cancelled_at IS NULL',
      setup.userId,
    );
    expect(rotations).toHaveLength(1);
  });

  it('duas confirmações simultâneas: apenas uma sucede e códigos antigos são invalidados uma vez', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    const prepBody = await bodyOf<{ data: { rotationId: string; recoveryCodes: string[] } }>(prep);
    const [a, b] = await Promise.all([
      setup.client.request('/auth/recovery/regenerate/confirm', {
        method: 'POST',
        json: { rotationId: prepBody.data.rotationId, saved: true },
      }),
      setup.client.request('/auth/recovery/regenerate/confirm', {
        method: 'POST',
        json: { rotationId: prepBody.data.rotationId, saved: true },
      }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);

    const oldCode = await setup.client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: setup.recoveryCodes[0] },
    });
    expect([401, 409]).toContain(oldCode.status);

    const newCode = await setup.client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: prepBody.data.recoveryCodes[0] },
    });
    expect(newCode.status).toBe(200);
  });

  it('confirmação após expiração falha e preserva códigos antigos', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    const prepBody = await bodyOf<{ data: { rotationId: string; recoveryCodes: string[] } }>(prep);
    await executeSql(
      `UPDATE recovery_code_rotations SET created_at = '2026-01-01T00:00:00.000Z', expires_at = '2026-01-01T00:00:01.000Z' WHERE id = '${prepBody.data.rotationId}'`,
    );

    const confirm = await setup.client.request('/auth/recovery/regenerate/confirm', {
      method: 'POST',
      json: { rotationId: prepBody.data.rotationId, saved: true },
    });
    expect(confirm.status).toBe(409);

    const oldCode = await setup.client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: setup.recoveryCodes[0] },
    });
    expect(oldCode.status).toBe(200);
  });

  it('cancelamento concorrente com confirmação: apenas um sucede; estado final consistente', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    const prepBody = await bodyOf<{ data: { rotationId: string; recoveryCodes: string[] } }>(prep);
    const [confirm, cancel] = await Promise.all([
      setup.client.request('/auth/recovery/regenerate/confirm', {
        method: 'POST',
        json: { rotationId: prepBody.data.rotationId, saved: true },
      }),
      setup.client.request('/auth/recovery/regenerate/cancel', {
        method: 'POST',
        json: { rotationId: prepBody.data.rotationId },
      }),
    ]);
    const statuses = [confirm.status, cancel.status].sort();
    expect(statuses).toEqual([200, 409]);

    const rows = await all<{ confirmed_at: string | null; cancelled_at: string | null }>(
      'SELECT confirmed_at, cancelled_at FROM recovery_code_rotations WHERE id = ?',
      prepBody.data.rotationId,
    );
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    const confirmed = row.confirmed_at !== null;
    const cancelled = row.cancelled_at !== null;
    expect(confirmed !== cancelled).toBe(true);

    // Códigos antigos funcionam apenas se cancelou; novos apenas se confirmou.
    const oldCode = await setup.client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: setup.recoveryCodes[0] },
    });
    const newCodeClient = await newClient('203.0.113.99');
    const newCode = await newCodeClient.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: prepBody.data.recoveryCodes[0] },
    });
    if (confirmed) {
      expect([401, 409]).toContain(oldCode.status);
      expect(newCode.status).toBe(200);
    } else {
      expect(oldCode.status).toBe(200);
      expect([401, 409]).toContain(newCode.status);
    }
  });

  it('replay de confirmação é rejeitado', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    const prepBody = await bodyOf<{ data: { rotationId: string } }>(prep);
    const first = await setup.client.request('/auth/recovery/regenerate/confirm', {
      method: 'POST',
      json: { rotationId: prepBody.data.rotationId, saved: true },
    });
    expect(first.status).toBe(200);
    const replay = await setup.client.request('/auth/recovery/regenerate/confirm', {
      method: 'POST',
      json: { rotationId: prepBody.data.rotationId, saved: true },
    });
    expect(replay.status).toBe(409);
  });

  it('falha na confirmação atômica preserva códigos antigos', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    const prepBody = await bodyOf<{ data: { rotationId: string } }>(prep);
    // Força falha: cancela antes de confirmar (confirm verá já processado)
    await setup.client.request('/auth/recovery/regenerate/cancel', {
      method: 'POST',
      json: { rotationId: prepBody.data.rotationId },
    });
    const confirm = await setup.client.request('/auth/recovery/regenerate/confirm', {
      method: 'POST',
      json: { rotationId: prepBody.data.rotationId, saved: true },
    });
    expect(confirm.status).toBe(409);
    const oldCode = await setup.client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: setup.recoveryCodes[0] },
    });
    expect(oldCode.status).toBe(200);
  });

  it('códigos antigos só são invalidados após confirmação bem-sucedida', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    const prepBody = await bodyOf<{ data: { rotationId: string; recoveryCodes: string[] } }>(prep);

    // Antes da confirmação, códigos antigos ainda existem e não foram usados.
    const before = await all<{ used_at: string | null }>(
      'SELECT used_at FROM recovery_codes WHERE user_id = ?',
      setup.userId,
    );
    expect(before).toHaveLength(10);
    expect(before.every((r) => r.used_at === null)).toBe(true);

    const confirm = await setup.client.request('/auth/recovery/regenerate/confirm', {
      method: 'POST',
      json: { rotationId: prepBody.data.rotationId, saved: true },
    });
    expect(confirm.status).toBe(200);

    const oldCode = await setup.client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: setup.recoveryCodes[0] },
    });
    expect([401, 409]).toContain(oldCode.status);
  });

  it('reautenticação expirada é rejeitada em operação sensível', async () => {
    const setup = await performSetup();
    await reauthWith(setup.client, setup.authenticator);
    // Expira a reautenticação
    await executeSql(
      `UPDATE sessions SET last_reauthenticated_at = '2000-01-01T00:00:00.000Z' WHERE user_id = '${setup.userId}'`,
    );
    const prep = await setup.client.request('/auth/recovery/regenerate/prepare', {
      method: 'POST',
      json: {},
    });
    expect(prep.status).toBe(403);
  });
});
