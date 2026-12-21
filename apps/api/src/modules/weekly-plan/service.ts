import { sql, type SQL } from 'drizzle-orm';
import { auditStatement, newId, type Database } from '@personal-os/db';
import {
  WEEKLY_PLAN_ALGORITHM,
  assertWeekStart,
  conflict,
  localDateFor,
  normalizeWeeklySelection,
  notFound,
  rankWeeklyCandidates,
  validationError,
  weekRangeFor,
  weeklyCapacityCheck,
  weeklyItemState,
  weeklyProgress,
} from '@personal-os/domain';
import type {
  SaveWeeklyPlanRequest,
  WeeklyCandidateDto,
  WeeklyPlanDto,
  WeeklyPlanItemDto,
} from '@personal-os/shared';
import { envelope, type MutatingRequest } from '../goals/service';
import { executeIdempotent, type IdempotentResult } from '../operations/idempotency';

export type { MutatingRequest };

const MANUAL_SOURCE_ID = 'src_manual';
const CANDIDATE_POOL = 500;
const CANDIDATE_LIMIT = 30;

export interface WeeklyPlanContext {
  db: Database;
  requestId: string;
  subject: string;
  ipHash: string | null;
  now: string;
  timezone: string;
}

interface PlanRow {
  id: string;
  intention: string | null;
  version: number;
  updatedAt: string;
}

interface TaskRow {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  estimateMinutes: number | null;
  completedAt: string | null;
  deletedAt: string | null;
}

const LIMITATIONS = [
  'A sugestão de candidatas é determinística (prioridade, prazo e andamento) e não é recomendação causal.',
  'O progresso conta apenas as tarefas do plano; canceladas e removidas saem da base da taxa.',
  'Capacidade usa somente estimativas informadas; tarefas sem estimativa não recebem tempo inventado.',
];

function todayFor(ctx: WeeklyPlanContext): string {
  const ms = Date.parse(ctx.now);
  if (Number.isNaN(ms)) throw validationError('Instante da requisição inválido.');
  return localDateFor(ms, ctx.timezone);
}

async function findPlan(ctx: WeeklyPlanContext, weekStart: string): Promise<PlanRow | undefined> {
  const rows = (await ctx.db.all(sql`
    SELECT id, intention, version, updated_at AS "updatedAt"
    FROM weekly_plans WHERE week_start = ${weekStart} LIMIT 1
  `)) as PlanRow[];
  return rows[0];
}

async function planTasks(
  ctx: WeeklyPlanContext,
  planId: string,
): Promise<Array<TaskRow & { position: number; planTitle: string }>> {
  return (await ctx.db.all(sql`
    SELECT i.position AS "position", i.task_title AS "planTitle", t.id AS "id", t.title AS "title",
      t.status AS "status", t.priority AS "priority", t.due_date AS "dueDate",
      t.estimate_minutes AS "estimateMinutes", t.completed_at AS "completedAt", t.deleted_at AS "deletedAt"
    FROM weekly_plan_items i INNER JOIN tasks t ON t.id = i.task_id
    WHERE i.plan_id = ${planId} ORDER BY i.position ASC LIMIT 10
  `)) as Array<TaskRow & { position: number; planTitle: string }>;
}

async function activeCapacityMinutes(ctx: WeeklyPlanContext): Promise<number | null> {
  const rows = (await ctx.db.all(sql`
    SELECT weekly_minutes AS "weeklyMinutes" FROM capacity_profiles WHERE is_active = 1 LIMIT 1
  `)) as Array<{ weeklyMinutes: number }>;
  return rows[0]?.weeklyMinutes ?? null;
}

function itemDto(row: TaskRow & { position: number; planTitle: string }): WeeklyPlanItemDto {
  return {
    taskId: row.id,
    position: row.position,
    title: row.title,
    state: weeklyItemState(row),
    taskStatus: row.status,
    priority: row.priority,
    dueDate: row.dueDate,
    estimateMinutes: row.estimateMinutes,
    completedAt: row.completedAt,
  };
}

function buildDto(
  weekStart: string,
  weekEnd: string,
  timezone: string,
  plan: PlanRow | null,
  rows: Array<TaskRow & { position: number; planTitle: string }>,
  weeklyMinutes: number | null,
  candidates: WeeklyCandidateDto[],
): WeeklyPlanDto {
  const items = rows.map(itemDto);
  return {
    algorithm: WEEKLY_PLAN_ALGORITHM,
    weekStart,
    weekEnd,
    timezone,
    plan,
    items,
    progress: weeklyProgress(items.map((item) => item.state)),
    capacity: weeklyCapacityCheck(
      weeklyMinutes,
      items
        .filter((i) => i.state === 'open' || i.state === 'blocked' || i.state === 'completed')
        .map((i) => i.estimateMinutes),
    ),
    candidates,
    limitations: LIMITATIONS,
  };
}

async function loadCandidates(
  ctx: WeeklyPlanContext,
  weekStart: string,
  weekEnd: string,
  excludeIds: ReadonlySet<string>,
): Promise<WeeklyCandidateDto[]> {
  const rows = (await ctx.db.all(sql`
    SELECT id, title, status, priority, due_date AS "dueDate", estimate_minutes AS "estimateMinutes"
    FROM tasks
    WHERE deleted_at IS NULL AND status IN ('todo','in_progress')
    ORDER BY updated_at DESC LIMIT ${CANDIDATE_POOL}
  `)) as Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
    estimateMinutes: number | null;
  }>;
  const pool = rows.filter((row) => !excludeIds.has(row.id));
  const byId = new Map(pool.map((row) => [row.id, row]));
  return rankWeeklyCandidates(pool, weekStart, weekEnd)
    .slice(0, CANDIDATE_LIMIT)
    .flatMap((score) => {
      const row = byId.get(score.id);
      return row === undefined
        ? []
        : [
            {
              taskId: row.id,
              title: row.title,
              status: row.status,
              priority: row.priority,
              dueDate: row.dueDate,
              estimateMinutes: row.estimateMinutes,
              score: score.score,
              reasons: score.reasons,
            },
          ];
    });
}

export async function getWeeklyPlan(
  ctx: WeeklyPlanContext,
  requestedWeekStart: string | undefined,
): Promise<WeeklyPlanDto> {
  const range =
    requestedWeekStart === undefined
      ? weekRangeFor(todayFor(ctx))
      : (assertWeekStart(requestedWeekStart), weekRangeFor(requestedWeekStart));
  const plan = await findPlan(ctx, range.weekStart);
  const rows = plan === undefined ? [] : await planTasks(ctx, plan.id);
  const candidates = await loadCandidates(
    ctx,
    range.weekStart,
    range.weekEnd,
    new Set(rows.map((r) => r.id)),
  );
  return buildDto(
    range.weekStart,
    range.weekEnd,
    ctx.timezone,
    plan ?? null,
    rows,
    await activeCapacityMinutes(ctx),
    candidates,
  );
}

export async function saveWeeklyPlan(
  ctx: WeeklyPlanContext,
  request: MutatingRequest,
  input: SaveWeeklyPlanRequest,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  assertWeekStart(input.weekStart);
  const { weekStart, weekEnd } = weekRangeFor(input.weekStart);
  const taskIds = normalizeWeeklySelection(input.taskIds);
  let existing: PlanRow | undefined;
  let tasks: TaskRow[] = [];
  let weeklyMinutes: number | null = null;

  return executeIdempotent(
    {
      db: ctx.db,
      subject: ctx.subject,
      method: request.method,
      path: request.path,
      query: request.query,
      clientKey: request.clientKey,
      rawBody: request.rawBody,
      now: ctx.now,
      validate: async () => {
        // Semana encerrada é histórico: planejar retroativamente falsificaria a comparação.
        if (weekEnd < todayFor(ctx))
          throw validationError('Semana encerrada não pode ser planejada.');
        existing = await findPlan(ctx, weekStart);
        if (existing === undefined) {
          if (expectedVersion !== undefined) throw conflict('Plano da semana não existe.');
        } else if (expectedVersion === undefined || expectedVersion !== existing.version) {
          throw conflict('Plano da semana foi alterado por outra operação.');
        }
        const inPlan = new Set(
          existing === undefined ? [] : (await planTasks(ctx, existing.id)).map((r) => r.id),
        );
        const found = (await ctx.db.all(sql`
          SELECT id, title, status, priority, due_date AS "dueDate",
            estimate_minutes AS "estimateMinutes", completed_at AS "completedAt", deleted_at AS "deletedAt"
          FROM tasks WHERE id IN (${sql.join(
            taskIds.map((id) => sql`${id}`),
            sql`, `,
          )})
        `)) as TaskRow[];
        const byId = new Map(found.map((row) => [row.id, row]));
        tasks = taskIds.map((id) => {
          const row = byId.get(id);
          if (row === undefined || row.deletedAt !== null) throw notFound('Tarefa não encontrada.');
          const open = row.status === 'todo' || row.status === 'in_progress';
          if (!open && !inPlan.has(id)) {
            throw validationError('Só tarefas abertas podem entrar no plano da semana.');
          }
          return row;
        });
        weeklyMinutes = await activeCapacityMinutes(ctx);
      },
    },
    ({ opId, now }) => {
      const planId = existing?.id ?? newId();
      const version = (existing?.version ?? 0) + 1;
      const intention = input.intention ?? null;
      const statements: SQL[] = [];
      if (existing === undefined) {
        statements.push(
          sql`INSERT INTO weekly_plans (id, week_start, week_end, timezone, intention, source_id, version, created_operation_id, created_at, updated_at)
            VALUES (${planId}, ${weekStart}, ${weekEnd}, ${ctx.timezone}, ${intention}, ${MANUAL_SOURCE_ID}, 1, ${opId}, ${now}, ${now})`,
        );
      } else {
        statements.push(
          sql`UPDATE weekly_plans SET intention = ${intention}, version = ${version}, timezone = ${ctx.timezone},
            updated_operation_id = ${opId}, updated_at = ${now}
            WHERE id = ${planId} AND version = ${existing.version}`,
          sql`DELETE FROM weekly_plan_items WHERE plan_id = ${planId}`,
        );
      }
      tasks.forEach((task, index) => {
        statements.push(
          sql`INSERT INTO weekly_plan_items (plan_id, task_id, position, task_title, created_at)
            VALUES (${planId}, ${task.id}, ${index + 1}, ${task.title}, ${now})`,
        );
      });
      statements.push(
        auditStatement(
          {
            entityType: 'weekly_plan',
            entityId: planId,
            action: existing === undefined ? 'create' : 'update',
            actorType: 'user',
            actorId: ctx.subject,
            ...(existing === undefined
              ? {}
              : { beforeJson: JSON.stringify({ version: existing.version }) }),
            afterJson: JSON.stringify({ weekStart, taskIds, version }),
            requestId: ctx.requestId,
            ipHash: ctx.ipHash,
          },
          existing !== undefined,
        ),
      );
      const dto = buildDto(
        weekStart,
        weekEnd,
        ctx.timezone,
        { id: planId, intention, version, updatedAt: now },
        tasks.map((task, index) => ({ ...task, position: index + 1, planTitle: task.title })),
        weeklyMinutes,
        [],
      );
      return {
        status: existing === undefined ? (201 as const) : (200 as const),
        bodyJson: envelope(ctx.requestId, dto),
        statements,
      };
    },
  );
}
