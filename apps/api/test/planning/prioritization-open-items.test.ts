import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, performSetup, type Client } from '../auth/helpers';
import { applyCurrentSchema, executeSql, resetDatabase, run } from '../db/helpers';

const AREA_ID = '01a1fb52-074d-7043-a390-7ce33d475268';
const id = (suffix: number) => `0194a4d0-0000-7000-8000-0000000005${suffix}`;
const PROJECT_ID = id(50);

interface Item {
  id: string;
  pendingDependencies: number;
}

describe('priorização considera só o que está aberto', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function itemsOf(path: string): Promise<Item[]> {
    const response = await client.request(path);
    expect(response.status).toBe(200);
    const { data } = await bodyOf<{
      data: { items?: Item[]; prioritization?: { items: Item[] } };
    }>(response);
    return data.items ?? data.prioritization?.items ?? [];
  }

  const PATHS = ['/planning/prioritization', '/planning/dashboard'];

  it.each(PATHS)('%s ignora metas alcançadas e canceladas', async (path) => {
    const statuses = ['draft', 'active', 'paused', 'achieved', 'cancelled'];
    for (const [index, status] of statuses.entries()) {
      await run(
        `INSERT INTO goals (id, area_id, title, horizon, status, priority, source_id)
         VALUES (?, ?, ?, 'medium', ?, 3, 'src_manual')`,
        id(10 + index),
        AREA_ID,
        `Meta ${status}`,
        status,
      );
      await run(
        `INSERT INTO strategic_goals (id, goal_id, horizon, importance) VALUES (?, ?, 'medium', 3)`,
        id(20 + index),
        id(10 + index),
      );
    }
    const ids = (await itemsOf(path)).map((item) => item.id).sort();
    expect(ids).toEqual([id(10), id(11), id(12)]);
  });

  it.each(PATHS)('%s conta só dependências ainda pendentes', async (path) => {
    await run(
      `INSERT INTO projects (id, title, status, priority, source_id) VALUES (?, 'Projeto', 'active', 'medium', 'src_manual')`,
      PROJECT_ID,
    );
    const task = (suffix: number, status: string) =>
      run(
        `INSERT INTO tasks (id, title, project_id, status, completed_at, source_id)
         VALUES (?, ?, ?, ?, ?, 'src_manual')`,
        id(suffix),
        `Tarefa ${suffix}`,
        PROJECT_ID,
        status,
        status === 'completed' ? '2026-12-01T10:00:00.000Z' : null,
      );
    await task(60, 'todo');
    await task(61, 'completed');
    await task(62, 'cancelled');
    await task(63, 'todo');
    await task(64, 'completed');
    const link = (from: number, to: number) =>
      run(
        `INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)`,
        id(from),
        id(to),
      );
    await link(60, 61); // já concluída
    await link(60, 62); // cancelada
    await link(60, 63); // pendente: a única que conta
    await link(64, 63); // a tarefa que dependia já terminou

    const project = (await itemsOf(path)).find((item) => item.id === PROJECT_ID);
    expect(project?.pendingDependencies).toBe(1);
  });
});
