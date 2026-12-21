import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyD55AuthRecoverySchema,
  applyWeeklyPlansMigration,
  applyWeeklyPlansSchema,
  executeSql,
  first,
  indexNames,
  resetDatabase,
  run,
  tableNames,
} from './helpers';

async function seedTasks(): Promise<void> {
  await run(
    `INSERT INTO tasks (id, title, source_id) VALUES ('t1','Um','src_manual'),('t2','Dois','src_manual')`,
  );
}

describe('migração 0015 — planos semanais', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('instala tabelas, índices e restrições', async () => {
    await applyWeeklyPlansSchema();
    await executeSql(seedSql);
    expect(await tableNames()).toEqual(
      expect.arrayContaining(['weekly_plans', 'weekly_plan_items']),
    );
    expect(await indexNames('weekly_plans')).toContain('uq_weekly_plans_week');
    await seedTasks();
    await run(
      `INSERT INTO weekly_plans (id, week_start, week_end, timezone) VALUES ('p1','2026-12-21','2026-12-27','UTC')`,
    );
    await run(
      `INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title) VALUES ('p1','t1',1,'Um')`,
    );
    // uma semana por plano, posição única, posição 1..5, tarefa única por plano
    await expect(
      run(
        `INSERT INTO weekly_plans (id, week_start, week_end, timezone) VALUES ('p2','2026-12-21','2026-12-27','UTC')`,
      ),
    ).rejects.toThrow(/UNIQUE/);
    await expect(
      run(
        `INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title) VALUES ('p1','t2',1,'Dois')`,
      ),
    ).rejects.toThrow(/UNIQUE/);
    await expect(
      run(
        `INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title) VALUES ('p1','t2',6,'Dois')`,
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run(
        `INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title) VALUES ('p1','t1',2,'Um')`,
      ),
    ).rejects.toThrow(/UNIQUE/);
    await expect(
      run(
        `INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title) VALUES ('p1','inexistente',2,'X')`,
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('upgrade a partir da 0014 preserva dados existentes', async () => {
    await applyD55AuthRecoverySchema();
    await executeSql(seedSql);
    await seedTasks();
    await applyWeeklyPlansMigration();
    const row = await first<{ n: number }>('SELECT count(*) AS n FROM tasks');
    expect(row.n).toBe(2);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM weekly_plans')).n).toBe(0);
  });

  it('tarefa com plano não pode ser apagada fisicamente; apagar plano remove itens', async () => {
    await applyWeeklyPlansSchema();
    await executeSql(seedSql);
    await seedTasks();
    await run(
      `INSERT INTO weekly_plans (id, week_start, week_end, timezone) VALUES ('p1','2026-12-21','2026-12-27','UTC')`,
    );
    await run(
      `INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title) VALUES ('p1','t1',1,'Um')`,
    );
    await expect(run(`DELETE FROM tasks WHERE id = 't1'`)).rejects.toThrow(/FOREIGN KEY/);
    await run(`DELETE FROM weekly_plans WHERE id = 'p1'`);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM weekly_plan_items')).n).toBe(0);
  });
});
