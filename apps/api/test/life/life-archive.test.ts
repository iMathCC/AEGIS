import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, first, resetDatabase } from '../db/helpers';

const PERIOD = '?from=2026-11-01&to=2026-11-30';

interface Envelope<T> {
  data: T;
  meta: { requestId: string };
}
interface Record {
  id: string;
  version: number;
  status?: string;
}

async function create(client: Client, path: string, json: object, key: string): Promise<Record> {
  const response = await client.request(path, {
    method: 'POST',
    json,
    headers: { 'Idempotency-Key': key },
  });
  expect(response.status).toBe(201);
  return (await bodyOf<Envelope<Record>>(response)).data;
}

describe('Arquivamento de registros de vida (exclusão reversível e auditada)', () => {
  let client: Client;
  let accountId: string;
  let txId: string;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
    accountId = (await create(client, '/life/finance/accounts', { name: 'Conta' }, 'acc')).id;
    txId = (
      await create(
        client,
        '/life/finance/transactions',
        { accountId, kind: 'expense', amountCents: 1500, date: '2026-11-10', description: 'Erro' },
        'tx',
      )
    ).id;
  });

  function archive(path: string, id: string, version: number | undefined, key: string) {
    return client.request(`${path}/${id}`, {
      method: 'DELETE',
      headers: {
        'Idempotency-Key': key,
        ...(version === undefined ? {} : { 'If-Match': String(version) }),
      },
    });
  }

  it('arquiva o lançamento, tira dos resumos e preserva linha, histórico e auditoria', async () => {
    const before = await bodyOf<Envelope<{ expenseCents: number }>>(
      await client.request(`/life/finance/summary${PERIOD}`),
    );
    expect(before.data.expenseCents).toBe(1500);

    const response = await archive('/life/finance/transactions', txId, 1, 'del-1');
    expect(response.status).toBe(200);
    expect((await bodyOf<Envelope<Record>>(response)).data).toMatchObject({
      status: 'archived',
      version: 2,
    });

    const after = await bodyOf<Envelope<{ expenseCents: number }>>(
      await client.request(`/life/finance/summary${PERIOD}`),
    );
    expect(after.data.expenseCents).toBe(0);

    const listed = await bodyOf<Envelope<Record[]>>(
      await client.request(`/life/finance/transactions${PERIOD}`),
    );
    expect(listed.data).toHaveLength(0);

    const row = await first<{ status: string; version: number }>(
      'SELECT status, version FROM finance_transactions WHERE id = ?',
      txId,
    );
    expect(row).toEqual({ status: 'archived', version: 2 });
    const audit = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_id = ? AND action = 'delete'",
      txId,
    );
    expect(audit).toHaveLength(1);
    const history = await bodyOf<Envelope<Record[]>>(
      await client.request('/life/finance/transactions/history'),
    );
    expect(history.data.some((item) => item.id === txId)).toBe(true);
  });

  it('exige versão, recusa versão divergente, id inexistente e repetição sobre registro arquivado', async () => {
    expect((await archive('/life/finance/transactions', txId, undefined, 'k1')).status).toBe(409);
    expect((await archive('/life/finance/transactions', txId, 9, 'k2')).status).toBe(409);
    expect((await archive('/life/finance/transactions', 'inexistente', 1, 'k3')).status).toBe(404);
    expect((await archive('/life/finance/transactions', txId, 1, 'k4')).status).toBe(200);
    // Nova chave sobre registro já arquivado não arquiva de novo.
    expect((await archive('/life/finance/transactions', txId, 2, 'k5')).status).toBe(409);
  });

  it('replay com a mesma chave devolve a mesma resposta sem novo efeito', async () => {
    const first1 = await archive('/life/finance/transactions', txId, 1, 'same');
    const second = await archive('/life/finance/transactions', txId, 1, 'same');
    expect(second.status).toBe(first1.status);
    expect(second.headers.get('Idempotent-Replayed')).toBe('true');
    const audit = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_id = ? AND action = 'delete'",
      txId,
    );
    expect(audit).toHaveLength(1);
  });

  it('não arquiva conta com lançamentos ativos; arquiva depois que ficam vazios', async () => {
    const blocked = await archive('/life/finance/accounts', accountId, 1, 'acc-1');
    expect(blocked.status).toBe(409);
    expect((await archive('/life/finance/transactions', txId, 1, 'tx-1')).status).toBe(200);
    expect((await archive('/life/finance/accounts', accountId, 1, 'acc-2')).status).toBe(200);
  });

  it('corrigir um lançamento não o conta em dobro nos resumos (regressão)', async () => {
    const corrected = await client.request(`/life/finance/transactions/${txId}`, {
      method: 'PATCH',
      json: { amountCents: 2000 },
      headers: { 'Idempotency-Key': 'fix-1', 'If-Match': '1' },
    });
    expect(corrected.status).toBe(201);
    const summary = await bodyOf<Envelope<{ expenseCents: number; netCents: number }>>(
      await client.request(`/life/finance/summary${PERIOD}`),
    );
    expect(summary.data.expenseCents).toBe(2000);
    expect(summary.data.netCents).toBe(-2000);
  });

  it('corrigir sessão de treino também não duplica o resumo (regressão)', async () => {
    const session = await create(
      client,
      '/life/training/sessions',
      { activityType: 'corrida', date: '2026-11-05', durationMinutes: 30 },
      'train',
    );
    const fixed = await client.request(`/life/training/sessions/${session.id}`, {
      method: 'PATCH',
      json: { durationMinutes: 45 },
      headers: { 'Idempotency-Key': 'train-fix', 'If-Match': '1' },
    });
    expect(fixed.status).toBe(201);
    const summary = await bodyOf<Envelope<{ durationMinutes: number; sessionCount: number }>>(
      await client.request(`/life/training/summary${PERIOD}`),
    );
    expect(summary.data.durationMinutes).toBe(45);
    expect(summary.data.sessionCount).toBe(1);
  });

  it('exige sessão e CSRF', async () => {
    const anonymous = await newClient();
    const response = await anonymous.request(`/life/finance/transactions/${txId}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': 'anon', 'If-Match': '1' },
    });
    expect(response.status).toBe(401);
    const row = await first<{ status: string }>(
      'SELECT status FROM finance_transactions WHERE id = ?',
      txId,
    );
    expect(row?.status).toBe('active');
  });
});
