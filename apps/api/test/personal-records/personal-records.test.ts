import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, first, resetDatabase, run } from '../db/helpers';

interface Envelope<T> {
  data: T;
}
interface Rec {
  key: string;
  kind: string;
  data: Record<string, unknown>;
  version: number;
}

const OPP = {
  company: 'Acme',
  role: 'Dev',
  stage: 'candidatado',
  appliedOn: '2026-12-01',
  nextStepOn: null,
  nextStep: null,
  url: null,
  notes: null,
};

describe('Registros pessoais (oportunidades, revisão e meta de leitura)', () => {
  let client: Client;
  let seq = 0;

  const put = (kind: string, key: string, data: unknown, idem?: string) => {
    seq += 1;
    return client.request(`/personal-records/${kind}/${key}`, {
      method: 'PUT',
      json: { data },
      headers: { 'Idempotency-Key': idem ?? `pr-${seq}` },
    });
  };
  const del = (kind: string, key: string) => {
    seq += 1;
    return client.request(`/personal-records/${kind}/${key}`, {
      method: 'DELETE',
      json: {},
      headers: { 'Idempotency-Key': `pr-del-${seq}` },
    });
  };
  const list = async (kind: string) =>
    (await bodyOf<Envelope<Rec[]>>(await client.request(`/personal-records?kind=${kind}`))).data;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  it('exige autenticação', async () => {
    const anon = await newClient();
    expect((await anon.request('/personal-records?kind=opportunity')).status).toBe(401);
  });

  it('cria, lista, atualiza (versão sobe) e arquiva oportunidade', async () => {
    expect((await put('opportunity', 'o1', OPP)).status).toBe(201);
    expect((await list('opportunity'))[0]?.data.company).toBe('Acme');
    const updated = await put('opportunity', 'o1', { ...OPP, stage: 'entrevista' });
    expect(updated.status).toBe(200);
    const rows = await list('opportunity');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.version).toBe(2);
    expect(rows[0]?.data.stage).toBe('entrevista');
    expect((await del('opportunity', 'o1')).status).toBe(200);
    expect(await list('opportunity')).toHaveLength(0);
    expect((await del('opportunity', 'o1')).status).toBe(404);
    const row = await first<{ status: string }>(`SELECT status FROM personal_records`);
    expect(row?.status).toBe('archived');
    // reativa ao salvar de novo
    expect((await put('opportunity', 'o1', OPP)).status).toBe(200);
    expect(await list('opportunity')).toHaveLength(1);
  });

  it('é idempotente com a mesma chave', async () => {
    expect((await put('reading_goal', 'weekly', { pagesPerWeek: 100 }, 'same')).status).toBe(201);
    const again = await put('reading_goal', 'weekly', { pagesPerWeek: 100 }, 'same');
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await all(`SELECT id FROM personal_records`)).toHaveLength(1);
  });

  it('rejeita dados inválidos, campos extras, tipo e chave desconhecidos', async () => {
    expect((await put('opportunity', 'o1', { ...OPP, stage: 'x' })).status).toBe(400);
    expect((await put('opportunity', 'o1', { ...OPP, extra: 1 })).status).toBe(400);
    expect((await put('opportunity', 'o1', { ...OPP, url: 'javascript:alert(1)' })).status).toBe(
      400,
    );
    expect((await put('reading_goal', 'weekly', { pagesPerWeek: 0 })).status).toBe(400);
    expect((await put('reading_review', 'n1', { intervalDays: 3 })).status).toBe(400);
    expect((await put('outro', 'k', {})).status).toBe(400);
    expect((await put('opportunity', 'a b', OPP)).status).toBe(400);
    expect(await all(`SELECT id FROM personal_records`)).toHaveLength(0);
  });

  it('a restrição do banco recusa tipo inválido', async () => {
    await expect(
      run(`INSERT INTO personal_records (id, kind, ref_id, data) VALUES ('x','nope','k','{}')`),
    ).rejects.toThrow(/CHECK/);
  });

  it('registra auditoria sem o conteúdo', async () => {
    await put('opportunity', 'o1', OPP);
    const audit = await first<{ n: number }>(
      `SELECT count(*) n FROM audit_log WHERE entity_type = 'personal_record' AND after_json NOT LIKE '%Acme%'`,
    );
    expect(Number(audit?.n)).toBe(1);
  });
});
