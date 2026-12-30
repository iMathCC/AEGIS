import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { timestamp } from './common';
import { sources } from './core';

/** Hábito do tracker diário. Encerrar preenche `end_date`; nada é apagado. */
export const habits = sqliteTable(
  'habits',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    minimum: text('minimum').notNull().default(''),
    position: integer('position').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    /**
     * Marcação automática: `study` (minutos no dia; `auto_ref` = curso, vazio = todo o estudo sem
     * hábito próprio) ou `training` (qualquer sessão no dia). Sem CHECK para a migration só
     * acrescentar colunas; a API valida.
     */
    autoKind: text('auto_kind', { enum: ['study', 'training'] }),
    autoRef: text('auto_ref'),
    autoMinutes: integer('auto_minutes'),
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
    check('habits_name_length', sql`length(${table.name}) BETWEEN 1 AND 60`),
    check('habits_minimum_length', sql`length(${table.minimum}) <= 120`),
    check('habits_start_format', sql`length(${table.startDate}) = 10`),
    check('habits_end_format', sql`${table.endDate} IS NULL OR length(${table.endDate}) = 10`),
    check('habits_version_positive', sql`${table.version} > 0`),
    index('idx_habits_source').on(table.sourceId),
  ],
);

/**
 * Peso e folgas fixas valem a partir de `effective_from` (AAAA-MM) até haver linha mais recente:
 * mudar a regra não reescreve a nota dos meses anteriores.
 */
export const habitRules = sqliteTable(
  'habit_rules',
  {
    id: text('id').primaryKey(),
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'restrict' }),
    effectiveFrom: text('effective_from').notNull(),
    weight: integer('weight').notNull(),
    /** Máscara de bits: bit 0 = domingo … bit 6 = sábado. */
    restMask: integer('rest_mask').notNull().default(0),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
  },
  (table) => [
    uniqueIndex('uq_habit_rules_habit_month').on(table.habitId, table.effectiveFrom),
    check(
      'habit_rules_month_format',
      sql`length(${table.effectiveFrom}) = 7 AND substr(${table.effectiveFrom}, 5, 1) = '-'`,
    ),
    check('habit_rules_weight', sql`${table.weight} BETWEEN 1 AND 5`),
    check('habit_rules_rest_mask', sql`${table.restMask} BETWEEN 0 AND 126`),
  ],
);

/** Resposta do dia por hábito. `cleared` desfaz a resposta preservando a linha e a versão. */
export const habitLogs = sqliteTable(
  'habit_logs',
  {
    id: text('id').primaryKey(),
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'restrict' }),
    localDate: text('local_date').notNull(),
    state: text('state', { enum: ['done', 'missed', 'excused', 'cleared'] }).notNull(),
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
    uniqueIndex('uq_habit_logs_habit_date').on(table.habitId, table.localDate),
    index('idx_habit_logs_date').on(table.localDate),
    index('idx_habit_logs_source').on(table.sourceId),
    check('habit_logs_date_format', sql`length(${table.localDate}) = 10`),
    check('habit_logs_state', sql`${table.state} IN ('done','missed','excused','cleared')`),
    check('habit_logs_version_positive', sql`${table.version} > 0`),
  ],
);
