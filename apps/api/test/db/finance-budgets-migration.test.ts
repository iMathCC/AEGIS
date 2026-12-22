import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyFinanceBudgetsMigration,
  applyFinanceBudgetsSchema,
  applyWeeklyPlansSchema,
  executeSql,
  first,
  indexNames,
  resetDatabase,
  run,
  tableNames,
} from './helpers';

async function seedCategory(): Promise<void> {
  await run(
    `INSERT INTO finance_categories (id, name, kind, source_id) VALUES ('c1','Mercado','expense','src_manual')`,
  );
}

describe('migração 0016 — orçamentos de finanças', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('instala tabela, índice único e restrições', async () => {
    await applyFinanceBudgetsSchema();
    await executeSql(seedSql);
    expect(await tableNames()).toContain('finance_budgets');
    expect(await indexNames('finance_budgets')).toContain('uq_finance_budgets_category_month');
    await seedCategory();
    await run(
      `INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents) VALUES ('b1','c1','2026-12',50000)`,
    );
    await expect(
      run(
        `INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents) VALUES ('b2','c1','2026-12',1)`,
      ),
    ).rejects.toThrow(/UNIQUE/);
    await expect(
      run(
        `INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents) VALUES ('b3','c1','2026-13x',1)`,
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run(
        `INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents) VALUES ('b4','c1','2027-01',-1)`,
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run(
        `INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents) VALUES ('b5','inexistente','2027-01',1)`,
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('upgrade a partir da 0015 preserva dados existentes', async () => {
    await applyWeeklyPlansSchema();
    await executeSql(seedSql);
    await seedCategory();
    await applyFinanceBudgetsMigration();
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM finance_categories')).n).toBe(1);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM finance_budgets')).n).toBe(0);
  });

  it('categoria com orçamento não pode ser apagada fisicamente', async () => {
    await applyFinanceBudgetsSchema();
    await executeSql(seedSql);
    await seedCategory();
    await run(
      `INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents) VALUES ('b1','c1','2026-12',50000)`,
    );
    await expect(run(`DELETE FROM finance_categories WHERE id = 'c1'`)).rejects.toThrow(
      /FOREIGN KEY/,
    );
  });
});
