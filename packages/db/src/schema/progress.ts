import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { timestamp } from './common';
import { sources } from './core';
import { habits } from './habits';

/** Colunas comuns às intenções e textos declarados pelo proprietário. */
const declared = () => ({
  sourceId: text('source_id')
    .notNull()
    .default('src_manual')
    .references(() => sources.id, { onDelete: 'restrict' }),
  version: integer('version').notNull().default(1),
  createdOperationId: text('created_operation_id'),
  updatedOperationId: text('updated_operation_id'),
  createdAt: timestamp('created_at'),
  updatedAt: timestamp('updated_at'),
});

/**
 * Meta de um período: mês (AAAA-MM) para estudo e treino, trimestre (AAAA-Tn) para livros.
 * `original_target` guarda a meta do início do período: baixá-la depois não some com a original.
 */
export const periodTargets = sqliteTable(
  'period_targets',
  {
    id: text('id').primaryKey(),
    period: text('period').notNull(),
    kind: text('kind', { enum: ['study', 'training', 'books'] }).notNull(),
    ref: text('ref').notNull().default(''),
    target: integer('target').notNull(),
    originalTarget: integer('original_target').notNull(),
    ...declared(),
  },
  (table) => [
    uniqueIndex('uq_period_targets').on(table.period, table.kind, table.ref),
    index('idx_period_targets_source').on(table.sourceId),
    check('period_targets_period', sql`length(${table.period}) = 7`),
    check('period_targets_kind', sql`${table.kind} IN ('study','training','books')`),
    check('period_targets_ref_length', sql`length(${table.ref}) <= 64`),
    check('period_targets_range', sql`${table.target} BETWEEN 0 AND 100000`),
    check('period_targets_original', sql`${table.originalTarget} BETWEEN 0 AND 100000`),
    check('period_targets_version_positive', sql`${table.version} > 0`),
  ],
);

/** Revisão escrita do mês. `change_text` reaparece no topo do mês seguinte. */
export const monthReviews = sqliteTable(
  'month_reviews',
  {
    month: text('month').primaryKey(),
    worked: text('worked').notNull().default(''),
    hindered: text('hindered').notNull().default(''),
    changeText: text('change_text').notNull().default(''),
    ...declared(),
  },
  (table) => [
    index('idx_month_reviews_source').on(table.sourceId),
    check('month_reviews_month', sql`length(${table.month}) = 7`),
    check('month_reviews_worked', sql`length(${table.worked}) <= 600`),
    check('month_reviews_hindered', sql`length(${table.hindered}) <= 600`),
    check('month_reviews_change', sql`length(${table.changeText}) <= 600`),
    check('month_reviews_version_positive', sql`${table.version} > 0`),
  ],
);

/** Prova de resultado de um hábito (nota, gravação, carga). Remoção é lógica. */
export const habitEvidence = sqliteTable(
  'habit_evidence',
  {
    id: text('id').primaryKey(),
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'restrict' }),
    localDate: text('local_date').notNull(),
    content: text('content').notNull(),
    status: text('status', { enum: ['active', 'archived'] })
      .notNull()
      .default('active'),
    ...declared(),
  },
  (table) => [
    index('idx_habit_evidence_habit_date').on(table.habitId, table.localDate),
    index('idx_habit_evidence_date').on(table.localDate),
    index('idx_habit_evidence_source').on(table.sourceId),
    check('habit_evidence_date', sql`length(${table.localDate}) = 10`),
    check('habit_evidence_content', sql`length(${table.content}) BETWEEN 1 AND 200`),
    check('habit_evidence_status', sql`${table.status} IN ('active','archived')`),
    check('habit_evidence_version_positive', sql`${table.version} > 0`),
  ],
);
