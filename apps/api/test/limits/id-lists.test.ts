import { beforeEach, describe, expect, it } from 'vitest';
import { all, executeSql } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

const NOW = '2026-12-01T00:00:00.000Z';

/**
 * `size` itens de cada tipo, todos ligados a registros distintos: assim cada
 * tela precisa resolver `size` ids diferentes na mesma leitura.
 */
async function seedItems(size: number): Promise<void> {
  const rows = `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${size - 1})`;
  const id = (kind: number, index = 'i') =>
    `'0193a4d${kind}-0000-7000-8000-' || printf('%012d', ${index})`;
  const [area] = await all<{ id: string }>("SELECT id FROM areas WHERE key = 'career'");
  const common = `'src_manual', 1, '${NOW}', '${NOW}'`;
  for (const statement of [
    `INSERT INTO goals (id, area_id, title, horizon, status, priority, progress_mode, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(1)}, '${area?.id}', 'Meta ' || i, 'medium', 'active', 3, 'manual', ${common} FROM n`,
    `INSERT INTO projects (id, title, status, priority, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(2)}, 'Projeto ' || i, 'active', 'medium', ${common} FROM n`,
    `INSERT INTO project_goals (project_id, goal_id) ${rows} SELECT ${id(2)}, ${id(1)} FROM n`,
    `INSERT INTO project_milestones (id, project_id, title, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(3)}, ${id(2)}, 'Marco ' || i, ${common} FROM n`,
    `INSERT INTO tasks (id, title, project_id, milestone_id, goal_id, status, priority, estimate_minutes, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(4)}, 'Tarefa ' || i, ${id(2)}, ${id(3)}, ${id(1)}, 'todo', 'medium', 10, ${common} FROM n`,
    `INSERT INTO time_entries (id, task_id, date, duration_minutes, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(5)}, ${id(4)}, '2026-12-08', 1, ${common} FROM n`,
    `INSERT INTO planning_cycles (id, name, start_date, end_date, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(6)}, 'Ciclo ' || i, '2026-01-01', '2026-02-01', ${common} FROM n`,
    `INSERT INTO planning_cycle_objectives (cycle_id, goal_id) ${rows} SELECT ${id(6)}, ${id(1)} FROM n`,
    `INSERT INTO weekly_reviews (id, week_start, week_end, timezone, snapshot_json, source_id, version, created_at, updated_at)
      ${rows} SELECT ${id(7)}, date('2020-01-06', '+' || (i * 7) || ' days'), date('2020-01-12', '+' || (i * 7) || ' days'),
        'America/Sao_Paulo', '{}', ${common} FROM n`,
    ...(
      [
        ['task', 4],
        ['weekly_review', 7],
      ] as const
    ).map(
      ([
        type,
        kind,
      ]) => `INSERT INTO audit_log (entity_type, entity_id, action, actor_type, created_at)
        ${rows} SELECT '${type}', ${id(kind)}, 'create', 'user', '${NOW}' FROM n`,
    ),
  ]) {
    await executeSql(`${statement};`);
  }
}

describe.each([99, 100, 101, 200])('telas com %i itens', (size) => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
    await seedItems(size);
  });

  it('respondem com a lista completa e os vínculos resolvidos', async () => {
    type Item = Record<string, unknown>;
    const list = async (path: string) => {
      const result = await send<Item[]>('GET', path);
      expect([path, result.status, result.message]).toEqual([path, 200, undefined]);
      return result.data;
    };

    const tasks = await list('/tasks?limit=200');
    expect(tasks).toHaveLength(size);
    expect(tasks.every((task) => task.projectTitle && task.milestoneTitle)).toBe(true);

    const projects = await list('/projects?limit=200');
    expect(projects).toHaveLength(size);
    expect(projects.every((project) => (project.goalIds as string[]).length === 1)).toBe(true);

    expect(await list('/goals?limit=200')).toHaveLength(size);
    expect(await list('/goals?limit=10')).toHaveLength(10);

    const cycles = await list('/planning/cycles?limit=200');
    expect(cycles).toHaveLength(size);
    expect(cycles.every((cycle) => (cycle.objectives as unknown[]).length === 1)).toBe(true);

    const timeline = await list('/execution/timeline?limit=200');
    expect(timeline).toHaveLength(size);

    expect((await list('/intelligence/timeline?limit=200')).length).toBeGreaterThanOrEqual(
      Math.min(size, 100),
    );

    for (const path of [
      '/goals/dashboard',
      '/execution/dashboard',
      '/planning/dashboard',
      '/planning/prioritization',
      '/planning/capacity?weekStart=2026-12-07',
      '/intelligence/dashboard',
      '/intelligence/next-actions',
      '/intelligence/life-dashboard',
      '/weekly-plan?weekStart=2026-12-07',
      '/adaptation/dashboard',
    ]) {
      await list(path);
    }

    const time = await send<{ observedMinutes: number; estimatedMinutes: number }>(
      'GET',
      '/life/time/summary?from=2026-12-07&to=2026-12-13',
    );
    expect(time.status).toBe(200);
    expect(time.data).toMatchObject({ estimatedMinutes: size * 10 });
  });
});
