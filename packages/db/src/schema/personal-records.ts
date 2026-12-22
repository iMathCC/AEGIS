import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { timestamp } from './common';

/**
 * Registros pessoais declarados pelo proprietário (intenções e estado de trabalho), fora das
 * tabelas de proveniência de `life`: oportunidades de carreira, estado de revisão espaçada de
 * notas de leitura e meta semanal de leitura. O conteúdo é JSON validado na borda da API.
 * Remoção é lógica (`status = 'archived'`).
 */
export const personalRecords = sqliteTable(
  'personal_records',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    refId: text('ref_id').notNull(),
    data: text('data').notNull(),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    createdOperationId: text('created_operation_id'),
    updatedOperationId: text('updated_operation_id'),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
  },
  (table) => [
    uniqueIndex('uq_personal_records_kind_ref').on(table.kind, table.refId),
    check(
      'personal_records_kind',
      sql`${table.kind} IN ('opportunity', 'reading_review', 'reading_goal')`,
    ),
    check('personal_records_status', sql`${table.status} IN ('active', 'archived')`),
    check('personal_records_version_positive', sql`${table.version} > 0`),
    check('personal_records_data_size', sql`length(${table.data}) <= 8000`),
    index('idx_personal_records_kind_status').on(table.kind, table.status),
  ],
);

export type PersonalRecordRow = typeof personalRecords.$inferSelect;
