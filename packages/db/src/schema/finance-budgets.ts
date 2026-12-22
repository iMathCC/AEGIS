import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { timestamp } from './common';
import { sources } from './core';
import { financeCategories } from './life';

/**
 * Orçamento mensal por categoria de despesa. É uma intenção do proprietário (planejado),
 * não um dado observado: por isso fica fora das tabelas de proveniência de `life`.
 *
 * Vale a partir de `effective_from` (AAAA-MM) até existir outra linha mais recente para a
 * mesma categoria. `limit_cents = 0` encerra o orçamento daquele mês em diante. Linhas de
 * meses anteriores permanecem: o histórico do que foi planejado não é reescrito.
 */
export const financeBudgets = sqliteTable(
  'finance_budgets',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => financeCategories.id, { onDelete: 'restrict' }),
    effectiveFrom: text('effective_from').notNull(),
    limitCents: integer('limit_cents').notNull(),
    sourceId: text('source_id')
      .notNull()
      .default('src_manual')
      .references(() => sources.id, { onDelete: 'restrict' }),
    version: integer('version').notNull().default(1),
    createdOperationId: text('created_operation_id'),
    updatedOperationId: text('updated_operation_id'),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
  },
  (table) => [
    uniqueIndex('uq_finance_budgets_category_month').on(table.categoryId, table.effectiveFrom),
    check(
      'finance_budgets_month_format',
      sql`length(${table.effectiveFrom}) = 7 AND substr(${table.effectiveFrom}, 5, 1) = '-'`,
    ),
    check('finance_budgets_limit_range', sql`${table.limitCents} BETWEEN 0 AND 10000000000000`),
    check('finance_budgets_version_positive', sql`${table.version} > 0`),
    index('idx_finance_budgets_source').on(table.sourceId),
  ],
);

export type FinanceBudgetRow = typeof financeBudgets.$inferSelect;
