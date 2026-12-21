import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { timestamp } from './common';
import { sources } from './core';
import { tasks } from './tasks';

/**
 * Plano semanal: de 1 a 5 tarefas prioritárias escolhidas pelo proprietário.
 * Uma linha por semana (segunda-feira ISO). O progresso é derivado do estado das
 * tarefas; nada é duplicado aqui além do instantâneo do título.
 */
export const weeklyPlans = sqliteTable(
  'weekly_plans',
  {
    id: text('id').primaryKey(),
    weekStart: text('week_start').notNull(),
    weekEnd: text('week_end').notNull(),
    timezone: text('timezone').notNull(),
    intention: text('intention'),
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
    uniqueIndex('uq_weekly_plans_week').on(table.weekStart),
    check('weekly_plans_week_format', sql`length(${table.weekStart}) = 10`),
    check('weekly_plans_week_order', sql`${table.weekEnd} >= ${table.weekStart}`),
    check('weekly_plans_timezone_length', sql`length(${table.timezone}) BETWEEN 1 AND 80`),
    check(
      'weekly_plans_intention_length',
      sql`${table.intention} IS NULL OR length(${table.intention}) <= 500`,
    ),
    check('weekly_plans_version_positive', sql`${table.version} > 0`),
    index('idx_weekly_plans_source').on(table.sourceId),
  ],
);

export const weeklyPlanItems = sqliteTable(
  'weekly_plan_items',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => weeklyPlans.id, { onDelete: 'cascade' }),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'restrict' }),
    position: integer('position').notNull(),
    taskTitle: text('task_title').notNull(),
    createdAt: timestamp('created_at'),
  },
  (table) => [
    uniqueIndex('uq_weekly_plan_items_task').on(table.planId, table.taskId),
    uniqueIndex('uq_weekly_plan_items_position').on(table.planId, table.position),
    check('weekly_plan_items_position', sql`${table.position} BETWEEN 1 AND 5`),
    check('weekly_plan_items_title_length', sql`length(${table.taskTitle}) BETWEEN 1 AND 180`),
    index('idx_weekly_plan_items_task').on(table.taskId),
  ],
);

export type WeeklyPlanRow = typeof weeklyPlans.$inferSelect;
export type WeeklyPlanItemRow = typeof weeklyPlanItems.$inferSelect;
