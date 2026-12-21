import { describe, expect, it } from 'vitest';
import { collectExport, exportFileName } from '@/features/settings/export-data';

const rowsOf = (n: number, start = 1) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${start + i}`, __rowid: start + i }));

describe('collectExport', () => {
  it('pagina por tabela e reúne todas as linhas', async () => {
    const data: Record<string, Array<Record<string, unknown>>> = { a: rowsOf(5), b: [] };
    const file = await collectExport(
      async () => ({
        tables: [
          { name: 'a', count: 5 },
          { name: 'b', count: 0 },
        ],
      }),
      async (table, after) => {
        const all = data[table] ?? [];
        const page = all.filter((r) => (r.__rowid as number) > after).slice(0, 2);
        const last = page[page.length - 1];
        const more =
          last !== undefined && all.some((r) => (r.__rowid as number) > (last.__rowid as number));
        return { rows: page, nextAfter: more ? (last!.__rowid as number) : null };
      },
      { now: () => new Date('2026-12-21T12:00:00.000Z') },
    );
    expect(file.counts).toEqual({ a: 5, b: 0 });
    expect(file.tables.a?.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(file.exportedAt).toBe('2026-12-21T12:00:00.000Z');
    expect(exportFileName(file.exportedAt)).toBe(
      'personal-os-export-2026-12-21T12-00-00-000Z.json',
    );
  });

  it('falha inteira se uma página falhar (sem arquivo parcial)', async () => {
    await expect(
      collectExport(
        async () => ({ tables: [{ name: 'a', count: 1 }] }),
        async () => {
          throw new Error('rede');
        },
      ),
    ).rejects.toThrow('rede');
  });

  it('falha se o total ficar abaixo do manifesto ou a paginação não avançar', async () => {
    await expect(
      collectExport(
        async () => ({ tables: [{ name: 'a', count: 3 }] }),
        async () => ({ rows: rowsOf(1), nextAfter: null }),
      ),
    ).rejects.toThrow(/incompleta/);
    await expect(
      collectExport(
        async () => ({ tables: [{ name: 'a', count: 1 }] }),
        async () => ({ rows: rowsOf(1), nextAfter: 0 }),
      ),
    ).rejects.toThrow(/inconsistente/);
  });

  it('respeita cancelamento', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      collectExport(
        async () => ({ tables: [{ name: 'a', count: 0 }] }),
        async () => ({ rows: [], nextAfter: null }),
        { signal: controller.signal },
      ),
    ).rejects.toThrow(/cancelada/);
  });
});
