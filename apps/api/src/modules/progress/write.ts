import { sql } from 'drizzle-orm';
import { newId } from '@personal-os/db';
import { conflict, notFound, periodRange, validationError } from '@personal-os/domain';
import type {
  CreateEvidenceRequest,
  SaveMonthReviewRequest,
  SaveTargetRequest,
} from '@personal-os/shared';
import { envelope, type MutatingRequest } from '../../lib/route-helpers';
import { operationBase, todayFor, userAudit, type DeclaredContext } from '../operations/declared';
import { executeIdempotent, type IdempotentResult } from '../operations/idempotency';

interface StoredTarget {
  target: number;
  originalTarget: number;
  version: number;
}

function assertVersion(existing: { version: number } | undefined, expected: number | undefined) {
  if (existing?.version !== expected) {
    throw conflict('O registro foi alterado por outra operação.');
  }
}

/**
 * Período encerrado é histórico. Antes de começar, a meta pode mudar à vontade; depois, a original
 * fica guardada e aparece na tela.
 */
export async function saveTarget(
  ctx: DeclaredContext,
  request: MutatingRequest,
  input: SaveTargetRequest,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  const { period, kind, ref, target } = input;
  const range = periodRange(period);
  let existing: StoredTarget | undefined;
  return executeIdempotent(
    {
      ...operationBase(ctx, request),
      validate: async () => {
        if (range.to < today) throw validationError('Período encerrado não aceita alteração.');
        if (kind === 'study' && ref !== '') {
          const course = await ctx.db.all(
            sql`SELECT id FROM courses WHERE id = ${ref} AND deleted_at IS NULL LIMIT 1`,
          );
          if (course.length === 0) throw notFound('Curso não encontrado.');
        }
        existing = (
          (await ctx.db.all(sql`
            SELECT target, original_target AS "originalTarget", version FROM period_targets
            WHERE period = ${period} AND kind = ${kind} AND ref = ${ref} LIMIT 1
          `)) as StoredTarget[]
        )[0];
        // Meta retirada (0) não aparece na tela: recriá-la não exige a versão.
        if (existing?.target === 0 && expectedVersion === undefined) return;
        assertVersion(existing, expectedVersion);
      },
    },
    ({ opId, now }) => {
      const version = (existing?.version ?? 0) + 1;
      const started = range.from < today;
      const original =
        existing === undefined || !started || existing.originalTarget === 0
          ? target
          : existing.originalTarget;
      const saved = { period, kind, ref, target, version };
      return {
        status: existing === undefined ? (201 as const) : (200 as const),
        bodyJson: envelope(ctx.requestId, saved),
        assertChangedAt: [0],
        statements: [
          existing === undefined
            ? sql`INSERT INTO period_targets (id, period, kind, ref, target, original_target, version, created_operation_id, created_at, updated_at)
                VALUES (${newId()}, ${period}, ${kind}, ${ref}, ${target}, ${original}, 1, ${opId}, ${now}, ${now})`
            : sql`UPDATE period_targets SET target = ${target}, original_target = ${original}, version = ${version},
                updated_operation_id = ${opId}, updated_at = ${now}
                WHERE period = ${period} AND kind = ${kind} AND ref = ${ref} AND version = ${existing.version}`,
          userAudit(
            ctx,
            'period_target',
            `${period}:${kind}:${ref}`,
            existing === undefined ? 'create' : 'update',
            saved,
            existing,
          ),
        ],
      };
    },
  );
}

export async function saveMonthReview(
  ctx: DeclaredContext,
  request: MutatingRequest,
  month: string,
  input: SaveMonthReviewRequest,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  let existing: { version: number } | undefined;
  return executeIdempotent(
    {
      ...operationBase(ctx, request),
      validate: async () => {
        if (month > today.slice(0, 7)) throw validationError('O mês ainda não começou.');
        existing = (
          (await ctx.db.all(
            sql`SELECT version FROM month_reviews WHERE month = ${month} LIMIT 1`,
          )) as Array<{ version: number }>
        )[0];
        assertVersion(existing, expectedVersion);
      },
    },
    ({ opId, now }) => {
      const version = (existing?.version ?? 0) + 1;
      return {
        status: existing === undefined ? (201 as const) : (200 as const),
        bodyJson: envelope(ctx.requestId, { month, version }),
        assertChangedAt: [0],
        statements: [
          existing === undefined
            ? sql`INSERT INTO month_reviews (month, worked, hindered, change_text, version, created_operation_id, created_at, updated_at)
                VALUES (${month}, ${input.worked}, ${input.hindered}, ${input.change}, 1, ${opId}, ${now}, ${now})`
            : sql`UPDATE month_reviews SET worked = ${input.worked}, hindered = ${input.hindered},
                change_text = ${input.change}, version = ${version}, updated_operation_id = ${opId}, updated_at = ${now}
                WHERE month = ${month} AND version = ${existing.version}`,
          // O texto é pessoal: a auditoria registra que mudou, não o conteúdo.
          userAudit(ctx, 'month_review', month, existing === undefined ? 'create' : 'update', {
            version,
          }),
        ],
      };
    },
  );
}

export async function createEvidence(
  ctx: DeclaredContext,
  request: MutatingRequest,
  input: CreateEvidenceRequest,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  return executeIdempotent(
    {
      ...operationBase(ctx, request),
      validate: async () => {
        if (input.date > today) throw validationError('A data não pode ser futura.');
        const habit = await ctx.db.all(
          sql`SELECT id FROM habits WHERE id = ${input.habitId} LIMIT 1`,
        );
        if (habit.length === 0) throw notFound('Hábito não encontrado.');
      },
    },
    ({ opId, now }) => {
      const id = newId();
      return {
        status: 201 as const,
        bodyJson: envelope(ctx.requestId, { id, version: 1 }),
        statements: [
          sql`INSERT INTO habit_evidence (id, habit_id, local_date, content, version, created_operation_id, created_at, updated_at)
            VALUES (${id}, ${input.habitId}, ${input.date}, ${input.text}, 1, ${opId}, ${now}, ${now})`,
          userAudit(ctx, 'habit_evidence', id, 'create', {
            habitId: input.habitId,
            date: input.date,
            version: 1,
          }),
        ],
      };
    },
  );
}

export async function archiveEvidence(
  ctx: DeclaredContext,
  request: MutatingRequest,
  id: string,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  let existing: { version: number } | undefined;
  return executeIdempotent(
    {
      ...operationBase(ctx, request),
      validate: async () => {
        existing = (
          (await ctx.db.all(
            sql`SELECT version FROM habit_evidence WHERE id = ${id} AND status = 'active' LIMIT 1`,
          )) as Array<{ version: number }>
        )[0];
        if (existing === undefined) throw notFound('Registro não encontrado.');
        assertVersion(existing, expectedVersion);
      },
    },
    ({ opId, now }) => {
      const version = (existing?.version ?? 0) + 1;
      return {
        status: 200 as const,
        bodyJson: envelope(ctx.requestId, { id, archived: true }),
        assertChangedAt: [0],
        statements: [
          sql`UPDATE habit_evidence SET status = 'archived', version = ${version},
            updated_operation_id = ${opId}, updated_at = ${now}
            WHERE id = ${id} AND version = ${existing?.version ?? 0}`,
          userAudit(ctx, 'habit_evidence', id, 'delete', { version }),
        ],
      };
    },
  );
}
