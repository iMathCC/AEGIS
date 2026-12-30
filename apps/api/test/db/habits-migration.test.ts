import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyCurrentSchema,
  applyHabitsMigration,
  applySessionBrowserSchema,
  executeSql,
  first,
  indexNames,
  resetDatabase,
  run,
  tableNames,
} from './helpers';

const HABIT = `INSERT INTO habits (id, name, position, start_date) VALUES ('h1','Leitura',1,'2027-01-01')`;
const log = (id: string, date: string, state: string, habit = 'h1') =>
  run(
    `INSERT INTO habit_logs (id, habit_id, local_date, state) VALUES ('${id}','${habit}','${date}','${state}')`,
  );
const rule = (id: string, month: string, weight: number, mask: number) =>
  run(
    `INSERT INTO habit_rules (id, habit_id, effective_from, weight, rest_mask) VALUES ('${id}','h1','${month}',${weight},${mask})`,
  );

describe('migração 0019 — hábitos', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('instala tabelas, índices únicos e restrições', async () => {
    await applyCurrentSchema();
    await executeSql(seedSql);
    expect(await tableNames()).toEqual(
      expect.arrayContaining(['habits', 'habit_rules', 'habit_logs']),
    );
    expect(await indexNames('habit_logs')).toContain('uq_habit_logs_habit_date');
    expect(await indexNames('habit_rules')).toContain('uq_habit_rules_habit_month');
    await run(HABIT);
    await log('l1', '2027-01-02', 'done');
    await expect(log('l2', '2027-01-02', 'missed')).rejects.toThrow(/UNIQUE/);
    await expect(log('l3', '2027-01-03', 'talvez')).rejects.toThrow(/CHECK/);
    await expect(log('l4', '2027-01-03', 'done', 'x')).rejects.toThrow(/FOREIGN KEY/);
    await rule('r1', '2027-01', 2, 1);
    await expect(rule('r2', '2027-01', 1, 0)).rejects.toThrow(/UNIQUE/);
    await expect(rule('r3', '2027-02', 6, 0)).rejects.toThrow(/CHECK/);
    await expect(rule('r4', '2027-02', 1, 127)).rejects.toThrow(/CHECK/);
    await expect(run(`DELETE FROM habits WHERE id = 'h1'`)).rejects.toThrow(/FOREIGN KEY/);
  });

  it('upgrade a partir da 0018 preserva dados existentes', async () => {
    await applySessionBrowserSchema();
    await executeSql(seedSql);
    await run(
      `INSERT INTO personal_records (id, kind, ref_id, data) VALUES ('p1','reading_goal','weekly','{}')`,
    );
    await applyHabitsMigration();
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM personal_records')).n).toBe(1);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM habits')).n).toBe(0);
  });
});
