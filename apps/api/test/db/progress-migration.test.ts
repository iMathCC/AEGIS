import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyHabitsSchema,
  applyProgressMigration,
  applyProgressSchema,
  executeSql,
  first,
  resetDatabase,
  run,
  tableNames,
} from './helpers';

const HABIT = `INSERT INTO habits (id, name, position, start_date) VALUES ('h1','Leitura',1,'2027-01-01')`;
const BOOK = `INSERT INTO reading_materials (id, title, reading_status, origin_kind, source_id) VALUES ('m1','Livro','finished','observed','src_manual')`;

describe('migração 0020 — metas, revisão do mês e provas', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('instala tabelas e restrições', async () => {
    await applyProgressSchema();
    await executeSql(seedSql);
    expect(await tableNames()).toEqual(
      expect.arrayContaining(['period_targets', 'month_reviews', 'habit_evidence']),
    );
    const target = (id: string, period: string, kind: string, value: number) =>
      run(
        `INSERT INTO period_targets (id, period, kind, target, original_target) VALUES ('${id}','${period}','${kind}',${value},${value})`,
      );
    await target('t1', '2027-01', 'study', 60);
    await expect(target('t2', '2027-01', 'study', 90)).rejects.toThrow(/UNIQUE/);
    await expect(target('t3', '2027-01', 'yoga', 1)).rejects.toThrow(/CHECK/);
    await expect(target('t4', '2027-1', 'study', 1)).rejects.toThrow(/CHECK/);
    await expect(target('t5', '2027-02', 'study', -1)).rejects.toThrow(/CHECK/);
    await expect(
      run(
        `INSERT INTO habit_evidence (id, habit_id, local_date, content) VALUES ('e1','x','2027-01-01','a')`,
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('upgrade a partir da 0019 preserva hábitos e livros, com as colunas novas nulas', async () => {
    await applyHabitsSchema();
    await executeSql(seedSql);
    await run(HABIT);
    await run(BOOK);
    await applyProgressMigration();
    expect(await first('SELECT name, auto_kind, auto_ref, auto_minutes FROM habits')).toEqual({
      name: 'Leitura',
      auto_kind: null,
      auto_ref: null,
      auto_minutes: null,
    });
    expect(await first('SELECT title, finished_on FROM reading_materials')).toEqual({
      title: 'Livro',
      finished_on: null,
    });
  });
});
