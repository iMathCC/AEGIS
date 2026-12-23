import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyCurrentSchema, executeSql, resetDatabase, run, tableNames } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { EXPORT_EXCLUDED_TABLES, EXPORT_TABLES } from '../../src/modules/export/tables';

interface Envelope<T> {
  data: T;
}
interface Manifest {
  format: string;
  version: number;
  tables: Array<{ name: string; count: number }>;
}
interface PageData {
  table: string;
  rows: Array<Record<string, unknown>>;
  nextAfter: number | null;
}

describe('Exportação pela interface', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  it('classifica toda tabela do esquema como exportada ou excluída (sem deriva)', async () => {
    const classified = new Set<string>([...EXPORT_TABLES, ...EXPORT_EXCLUDED_TABLES]);
    const unclassified = (await tableNames()).filter((name) => !classified.has(name));
    expect(unclassified).toEqual([]);
    const overlap = EXPORT_TABLES.filter((t) =>
      (EXPORT_EXCLUDED_TABLES as readonly string[]).includes(t),
    );
    expect(overlap).toEqual([]);
  });

  it('exige sessão', async () => {
    const anonymous = await newClient('203.0.113.77');
    const res = await anonymous.request('/export/manifest');
    expect(res.status).toBe(401);
  });

  it('manifesto lista contagens e nunca tabelas sensíveis', async () => {
    const res = await client.request('/export/manifest');
    expect(res.status).toBe(200);
    const { data } = await bodyOf<Envelope<Manifest>>(res);
    expect(data.format).toBe('aegis-export');
    const names = data.tables.map((t) => t.name);
    for (const secret of ['sessions', 'passkeys', 'recovery_codes', 'recovery_tokens']) {
      expect(names).not.toContain(secret);
    }
    expect(data.tables.find((t) => t.name === 'users')?.count).toBe(1);
  });

  it('pagina linhas por rowid e encerra com nextAfter nulo', async () => {
    const first = await bodyOf<Envelope<PageData>>(
      await client.request('/export/tables/areas?limit=3'),
    );
    expect(first.data.rows).toHaveLength(3);
    expect(first.data.nextAfter).not.toBeNull();
    const second = await bodyOf<Envelope<PageData>>(
      await client.request(`/export/tables/areas?limit=3&after=${first.data.nextAfter}`),
    );
    expect(second.data.rows.length).toBeGreaterThan(0);
    const seen = new Set([...first.data.rows, ...second.data.rows].map((r) => r.id));
    expect(seen.size).toBe(first.data.rows.length + second.data.rows.length);
    const all = await bodyOf<Envelope<PageData>>(
      await client.request('/export/tables/areas?limit=1000'),
    );
    expect(all.data.nextAfter).toBeNull();
  });

  it('recusa tabelas fora da lista e parâmetros inválidos', async () => {
    for (const name of ['sessions', 'passkeys', 'recovery_codes', 'sqlite_master', 'users%22']) {
      const res = await client.request(`/export/tables/${name}`);
      expect(res.status).toBe(404);
    }
    expect((await client.request('/export/tables/users?limit=0')).status).toBe(400);
    expect((await client.request('/export/tables/users?after=-1')).status).toBe(400);
  });

  it('linhas de users não carregam segredos', async () => {
    const res = await bodyOf<Envelope<PageData>>(await client.request('/export/tables/users'));
    const text = JSON.stringify(res.data.rows);
    expect(text).not.toMatch(/token|secret|hash/i);
  });

  it('exige reautenticação recente: sessão antiga não leva os dados', async () => {
    expect((await client.request('/export/manifest')).status).toBe(200);
    await run(`UPDATE sessions SET last_reauthenticated_at = '2020-01-01T00:00:00.000Z'`);
    for (const path of ['/export/manifest', '/export/tables/users']) {
      const res = await client.request(path);
      expect(res.status).toBe(403);
    }
    await run(`UPDATE sessions SET last_reauthenticated_at = NULL`);
    expect((await client.request('/export/manifest')).status).toBe(403);
  });
});
