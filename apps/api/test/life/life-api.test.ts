import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, first, resetDatabase } from '../db/helpers';

const ACCOUNT_ID = '01f30000-0000-7000-8000-000000000001';
const PERIOD = '?from=2026-11-01&to=2026-11-30';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean; truncated?: boolean };
}

async function dataOf<T>(response: Response): Promise<T> {
  expect(response.status).toBeLessThan(300);
  return (await bodyOf<Envelope<T>>(response)).data;
}

async function envelopeOf<T>(response: Response): Promise<Envelope<T>> {
  expect(response.status).toBeLessThan(300);
  return bodyOf<Envelope<T>>(response);
}

async function createAccount(client: Client, key = 'account-create'): Promise<string> {
  const response = await client.request('/life/finance/accounts', {
    method: 'POST',
    json: { name: 'Conta de teste', type: 'checking', currency: 'BRL' },
    headers: { 'Idempotency-Key': key },
  });
  expect(response.status).toBe(201);
  const account = await dataOf<{ id: string }>(response);
  return account.id;
}

describe('API de Dados Pessoais e Integração — Entrega 17', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  it('exige sessão, CSRF, parâmetros estritos, corpo fechado e idempotência', async () => {
    const anonymous = await newClient();
    for (const path of [
      `/life/dashboard${PERIOD}`,
      `/life/integration${PERIOD}`,
      '/life/imports',
      `/life/finance/transactions${PERIOD}`,
      `/life/health/summary${PERIOD}`,
      '/life/finance/accounts/history',
    ]) {
      expect((await anonymous.request(path)).status).toBe(401);
    }

    expect((await client.request(`/life/dashboard${PERIOD}&extra=1`)).status).toBe(400);
    expect((await client.request('/life/dashboard?from=2026-11-30&to=2026-11-01')).status).toBe(
      400,
    );
    expect((await client.request(`/life/dashboard${PERIOD}&limit=201`)).status).toBe(400);
    expect(
      (await client.request('/life/finance/transactions/history?cursor=invalido')).status,
    ).toBe(400);
    expect((await client.request('/life/imports?offset=10')).status).toBe(400);
    expect(
      (
        await client.request('/life/finance/accounts', {
          method: 'POST',
          json: { name: 'Conta', extra: 1 },
          headers: { 'Idempotency-Key': 'bad-body' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await client.request('/life/finance/accounts', {
          method: 'POST',
          json: { name: 'Conta' },
          headers: { 'Idempotency-Key': 'no-csrf' },
          skipCsrf: true,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await client.request('/life/finance/accounts', {
          method: 'POST',
          json: { name: 'Conta' },
        })
      ).status,
    ).toBe(400);
  });

  it('grava proveniência, aplica idempotência e corrige com versão e auditoria atômica', async () => {
    const created = await client.request('/life/finance/accounts', {
      method: 'POST',
      json: {
        name: 'Conta corrente',
        type: 'checking',
        currency: 'BRL',
        initialBalanceCents: 10_000,
      },
      headers: { 'Idempotency-Key': 'acc-create-v1' },
    });
    expect(created.status).toBe(201);
    const account = await dataOf<{
      id: string;
      version: number;
      sourceId: string;
      originKind: string;
      algorithmVersion: string;
      initialBalanceCents: number;
    }>(created);
    expect(account).toMatchObject({
      version: 1,
      sourceId: 'src_manual',
      originKind: 'observed',
      algorithmVersion: 'finance-summary-v1',
      initialBalanceCents: 10_000,
    });

    const replay = await client.request('/life/finance/accounts', {
      method: 'POST',
      json: {
        name: 'Conta corrente',
        type: 'checking',
        currency: 'BRL',
        initialBalanceCents: 10_000,
      },
      headers: { 'Idempotency-Key': 'acc-create-v1' },
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect((await dataOf<{ id: string }>(replay)).id).toBe(account.id);

    const transaction = await client.request('/life/finance/transactions', {
      method: 'POST',
      json: {
        accountId: account.id,
        kind: 'expense',
        amountCents: 2_500,
        date: '2026-11-02',
        description: 'Despesa sensível de teste',
      },
      headers: { 'Idempotency-Key': 'tx-create-v1' },
    });
    expect(transaction.status).toBe(201);
    const tx = await dataOf<{ id: string; version: number; status: string; kind: string }>(
      transaction,
    );
    expect(tx).toMatchObject({ version: 1, status: 'active', kind: 'expense' });

    expect(
      (
        await client.request(`/life/finance/transactions/${tx.id}`, {
          method: 'PATCH',
          json: { amountCents: 3_000 },
          headers: { 'Idempotency-Key': 'tx-no-ifmatch' },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await client.request(`/life/finance/transactions/${tx.id}`, {
          method: 'PATCH',
          json: { amountCents: 3_000 },
          headers: { 'Idempotency-Key': 'tx-wrong-version', 'If-Match': '99' },
        })
      ).status,
    ).toBe(409);

    const corrected = await client.request(`/life/finance/transactions/${tx.id}`, {
      method: 'PATCH',
      json: { amountCents: 3_000, correctionNote: 'valor revisado' },
      headers: { 'Idempotency-Key': 'tx-correct-v2', 'If-Match': '"1"' },
    });
    expect(corrected.status).toBe(201);
    const next = await dataOf<{
      id: string;
      version: number;
      correctsId: string;
      originKind: string;
      amountCents: number;
    }>(corrected);
    expect(next).toMatchObject({
      version: 2,
      correctsId: tx.id,
      originKind: 'corrected',
      amountCents: 3_000,
    });
    expect(next.id).not.toBe(tx.id);

    const history = await envelopeOf<{ id: string; version: number; status: string }[]>(
      await client.request('/life/finance/transactions/history?limit=50'),
    );
    expect(history.data.map((row) => row.status)).toEqual(['active', 'superseded']);

    const list = await envelopeOf<{ id: string; status: string }[]>(
      await client.request(`/life/finance/transactions${PERIOD}`),
    );
    expect(list.data).toHaveLength(1);
    expect(list.data[0]?.id).toBe(next.id);

    const audits = await all<{
      action: string;
      after_json: string | null;
      request_id: string | null;
    }>(
      "SELECT action, after_json, request_id FROM audit_log WHERE entity_type = 'finance_transaction' ORDER BY action",
    );
    expect(audits.map((row) => row.action)).toEqual(['create', 'create', 'update']);
    expect(audits.every((row) => row.request_id !== null)).toBe(true);
    expect(audits.some((row) => (row.after_json ?? '').includes('Despesa sensível de teste'))).toBe(
      false,
    );
  });

  it('limita paginação por cursor e rejeita cursor inválido', async () => {
    const accountId = await createAccount(client);
    for (let index = 0; index < 3; index += 1) {
      const response = await client.request('/life/finance/transactions', {
        method: 'POST',
        json: {
          accountId,
          kind: 'expense',
          amountCents: 100 + index,
          date: `2026-11-0${index + 1}`,
          description: `Despesa ${index}`,
        },
        headers: { 'Idempotency-Key': `page-tx-${index}` },
      });
      expect(response.status).toBe(201);
    }

    const firstPage = await envelopeOf<{ id: string }[]>(
      await client.request(`/life/finance/transactions${PERIOD}&limit=2`),
    );
    expect(firstPage.data).toHaveLength(2);
    expect(firstPage.meta.truncated).toBe(true);
    const cursor = firstPage.meta.nextCursor;
    expect(cursor).toBeDefined();

    const secondPage = await envelopeOf<{ id: string }[]>(
      await client.request(
        `/life/finance/transactions${PERIOD}&limit=2&cursor=${encodeURIComponent(cursor ?? '')}`,
      ),
    );
    expect(secondPage.data).toHaveLength(1);
    expect(firstPage.data.map((row) => row.id)).not.toContain(secondPage.data[0]?.id);

    expect((await client.request(`/life/finance/transactions${PERIOD}&cursor=%%%`)).status).toBe(
      400,
    );
  });

  it('valida referências e rejeita domínios e valores inconsistentes', async () => {
    expect(
      (
        await client.request('/life/finance/transactions', {
          method: 'POST',
          json: {
            accountId: 'conta-inexistente',
            kind: 'expense',
            amountCents: 100,
            date: '2026-11-01',
            description: 'Despesa',
          },
          headers: { 'Idempotency-Key': 'tx-bad-ref' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await client.request('/life/finance/transactions', {
          method: 'POST',
          json: {
            accountId: ACCOUNT_ID,
            kind: 'expense',
            amountCents: -1,
            date: '2026-11-01',
            description: 'Despesa',
          },
          headers: { 'Idempotency-Key': 'tx-bad-amount' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await client.request('/life/health/observations', {
          method: 'POST',
          json: { metricId: 'metrica-inexistente', date: '2026-11-01', value: 1 },
          headers: { 'Idempotency-Key': 'obs-bad-ref' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await client.request('/life/time/entries', {
          method: 'POST',
          json: {
            date: '2026-11-01',
            startAt: '2026-11-01T10:00:00.000Z',
            endAt: '2026-11-01T09:00:00.000Z',
          },
          headers: { 'Idempotency-Key': 'time-bad-interval' },
        })
      ).status,
    ).toBe(400);
  });

  it('pré-visualiza deduplica e confirma importação CSV com auditoria sem conteúdo sensível', async () => {
    const accountId = await createAccount(client);
    const csv = [
      'account_id,kind,amount_cents,date,description,external_id',
      `${accountId},expense,1200,2026-11-01,Nota sensível,ext-import-1`,
      `${accountId},expense,1200,2026-11-01,Nota sensível,ext-import-1`,
      `${accountId},expense,900,2026-11-02,=SUM(A1:A9),ext-import-2`,
    ].join('\n');

    const preview = await dataOf<{
      total: number;
      valid: number;
      duplicates: number;
      invalid: number;
      rows: { status: string; issues: { code: string }[] }[];
    }>(
      await client.request('/life/imports/preview', {
        method: 'POST',
        json: { domain: 'finance_transactions', format: 'csv', content: csv },
      }),
    );
    expect(preview.total).toBe(3);
    expect(preview.valid).toBe(1);
    expect(preview.duplicates).toBe(1);
    expect(preview.invalid).toBe(1);
    expect(preview.rows.map((row) => row.status)).toEqual(['valid', 'duplicate', 'invalid']);
    expect(preview.rows[2]?.issues.map((issue) => issue.code)).toContain('unsafe_content');

    expect(
      await first<{ total: number }>('SELECT count(*) AS total FROM life_import_batches'),
    ).toEqual({
      total: 0,
    });

    expect(
      (
        await client.request('/life/imports', {
          method: 'POST',
          json: { domain: 'finance_transactions', format: 'csv', content: csv },
          headers: { 'Idempotency-Key': 'import-no-confirm' },
        })
      ).status,
    ).toBe(400);

    const commit = await client.request('/life/imports', {
      method: 'POST',
      json: {
        domain: 'finance_transactions',
        format: 'csv',
        content: csv,
        fileName: 'extrato.csv',
        confirm: true,
      },
      headers: { 'Idempotency-Key': 'import-confirm-1' },
    });
    expect(commit.status).toBe(201);
    const report = await dataOf<{
      imported: number;
      invalid: number;
      duplicates: number;
      total: number;
      batchId: string;
    }>(commit);
    expect(report).toMatchObject({ imported: 1, invalid: 1, duplicates: 1, total: 3 });

    const replay = await client.request('/life/imports', {
      method: 'POST',
      json: {
        domain: 'finance_transactions',
        format: 'csv',
        content: csv,
        fileName: 'extrato.csv',
        confirm: true,
      },
      headers: { 'Idempotency-Key': 'import-confirm-1' },
    });
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect((await dataOf<{ batchId: string }>(replay)).batchId).toBe(report.batchId);

    const batches = await dataOf<{ batchId: string; imported: number }[]>(
      await client.request('/life/imports?limit=50'),
    );
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ imported: 1 });

    const batch = await first<{ source_id: string; report_json: string; file_name: string }>(
      'SELECT source_id, report_json, file_name FROM life_import_batches',
    );
    expect(batch.source_id).toBe('src_import');
    expect(batch.report_json).not.toContain('Nota sensível');
    expect(batch.file_name).toBe('extrato.csv');

    const audit = await first<{ after_json: string }>(
      "SELECT after_json FROM audit_log WHERE entity_type = 'life_import_batch'",
    );
    expect(audit.after_json).not.toContain('Nota sensível');

    const stored = await all<{ origin_kind: string; external_id: string }>(
      "SELECT origin_kind, external_id FROM finance_transactions WHERE status = 'active'",
    );
    expect(stored).toEqual([{ origin_kind: 'imported', external_id: 'ext-import-1' }]);
  });

  it('impõe limites de tamanho e linhas na importação', async () => {
    const huge = await client.request('/life/imports/preview', {
      method: 'POST',
      json: { domain: 'finance_transactions', format: 'csv', content: 'a'.repeat(12_001) },
    });
    expect(huge.status).toBe(400);

    const manyRows = [
      'activity_type,date,duration_minutes',
      ...Array.from({ length: 201 }, (_, index) => `walk,2026-11-01,${index + 1}`),
    ].join('\n');
    const response = await client.request('/life/imports/preview', {
      method: 'POST',
      json: { domain: 'training_sessions', format: 'csv', content: manyRows },
    });
    expect(response.status).toBe(400);
  });

  it('calcula resumos, cobertura e integração sem inventar valores ausentes', async () => {
    const accountId = await createAccount(client);
    const summaryRows = [
      {
        accountId,
        kind: 'income',
        amountCents: 10_000,
        date: '2026-11-01',
        description: 'Receita de teste',
      },
      {
        accountId,
        kind: 'expense',
        amountCents: 2_500,
        date: '2026-11-02',
        description: 'Despesa de teste',
      },
      {
        accountId,
        kind: 'transfer',
        amountCents: 9_000,
        date: '2026-11-03',
        description: 'Transferência de teste',
      },
    ] as const;
    for (const [index, body] of summaryRows.entries()) {
      const response = await client.request('/life/finance/transactions', {
        method: 'POST',
        json: body,
        headers: { 'Idempotency-Key': `summary-tx-${index}` },
      });
      expect(response.status).toBe(201);
    }

    const finance = await dataOf<{
      incomeCents: number;
      expenseCents: number;
      netCents: number;
      transfersExcluded: number;
      patrimonyCents: number | null;
      algorithmVersion: string;
      coverage: { limitations: string[] };
      limitations: string[];
    }>(await client.request(`/life/finance/summary${PERIOD}`));
    expect(finance).toMatchObject({
      incomeCents: 10_000,
      expenseCents: 2_500,
      netCents: 7_500,
      transfersExcluded: 1,
      patrimonyCents: null,
      algorithmVersion: 'finance-summary-v1',
    });
    expect(finance.limitations.join(' ')).toMatch(/composição informada/);
    expect(finance.coverage.limitations.join(' ')).toMatch(/Ausência de registro/);

    const metric = await client.request('/life/health/metrics', {
      method: 'POST',
      json: { key: 'sleep_minutes', label: 'Sono', unit: 'minutos' },
      headers: { 'Idempotency-Key': 'health-metric' },
    });
    expect(metric.status).toBe(201);
    const { id: metricId } = await dataOf<{ id: string }>(metric);
    const observation = await client.request('/life/health/observations', {
      method: 'POST',
      json: { metricId, date: '2026-11-02', value: 480 },
      headers: { 'Idempotency-Key': 'health-observation' },
    });
    expect(observation.status).toBe(201);

    const health = await dataOf<{
      metrics: { metricKey: string; latestValue: number | null; observationCount: number }[];
      limitations: string[];
    }>(await client.request(`/life/health/summary${PERIOD}`));
    expect(health.metrics).toEqual([
      {
        metricKey: 'sleep_minutes',
        latestValue: 480,
        latestDate: '2026-11-02',
        observationCount: 1,
      },
    ]);
    expect(health.limitations.join(' ')).toMatch(/não medições clínicas/);

    const dashboard = await dataOf<{
      domains: { domain: string; recordCount: number }[];
      integration: { sources: string[]; limitations: string[] };
    }>(await client.request(`/life/dashboard${PERIOD}`));
    expect(dashboard.domains).toHaveLength(11);
    expect(dashboard.domains.every((domain) => domain.recordCount >= 0)).toBe(true);
    expect(dashboard.integration.sources).toContain('finance');
    expect(dashboard.integration.limitations.join(' ')).toMatch(/nenhuma causalidade/);

    const integration = await dataOf<{ relations: { id: string }[]; algorithmVersion: string }>(
      await client.request(`/life/integration${PERIOD}`),
    );
    expect(integration.relations.length).toBeGreaterThan(0);
    expect(integration.algorithmVersion).toBe('life-integration-v1');
  });

  it('mantém figuras sensíveis fora de logs e snapshots de auditoria', async () => {
    const accountId = await createAccount(client);
    const response = await client.request('/life/finance/transactions', {
      method: 'POST',
      json: {
        accountId,
        kind: 'expense',
        amountCents: 42,
        date: '2026-11-01',
        description: 'Descrição sigilosa única',
        notes: 'Nota particular sigilosa',
      },
      headers: { 'Idempotency-Key': 'audit-sensitive' },
    });
    expect(response.status).toBe(201);
    const audits = await all<{ after_json: string }>(
      "SELECT after_json FROM audit_log WHERE entity_type = 'finance_transaction'",
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.after_json).not.toContain('Descrição sigilosa única');
    expect(audits[0]?.after_json).not.toContain('Nota particular sigilosa');
  });
});
