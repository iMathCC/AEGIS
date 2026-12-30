import { sql } from 'drizzle-orm';
import { auditStatement, newId, type Database } from '@personal-os/db';
import {
  HABIT_CLOSE_DAY,
  HABIT_EXCUSED_PER_MONTH,
  HABIT_MONTH_ALGORITHM,
  HABIT_PENDING_DAYS,
  HABIT_PROJECTION_MIN_DAYS,
  addLocalDays,
  conflict,
  habitDayState,
  habitMonthScore,
  habitRuleFor,
  habitScore,
  isHabitMonthOpen,
  localDateFor,
  monthDays,
  notFound,
  tallyHabit,
  validationError,
  type HabitLogState,
  type HabitRule,
} from '@personal-os/domain';
import {
  MAX_ACTIVE_HABITS,
  type CreateHabitRequest,
  type HabitDayDto,
  type HabitTodayItemDto,
  type HabitsMonthDto,
  type HabitsTodayDto,
  type SaveHabitLogRequest,
  type UpdateHabitRequest,
} from '@personal-os/shared';
import { envelope, type MutatingRequest } from '../../lib/route-helpers';
import { executeIdempotent, type IdempotentResult } from '../operations/idempotency';

export interface HabitContext {
  db: Database;
  requestId: string;
  subject: string;
  ipHash: string | null;
  now: string;
  timezone: string;
}

interface HabitRow {
  id: string;
  name: string;
  minimum: string;
  position: number;
  startDate: string;
  endDate: string | null;
  version: number;
}
interface LogRow {
  habitId: string;
  date: string;
  state: SaveHabitLogRequest['state'];
  version: number;
}
interface LoadedHabit extends HabitRow {
  rules: HabitRule[];
}

const LIMITATIONS = [
  'A nota de cada hábito é cumpridos ÷ dias exigidos já respondidos; folgas não entram, e um dia de folga cumprido conta a favor.',
  'A nota do mês é a média dos hábitos ponderada pelo peso de cada um.',
  `Dia sem resposta fica pendente por ${HABIT_PENDING_DAYS} dias e depois conta como falta, mas pode ser corrigido até o dia ${HABIT_CLOSE_DAY} do mês seguinte.`,
  `A faixa provável mantém o ritmo atual, com um desvio-padrão, e só aparece com ${HABIT_PROJECTION_MIN_DAYS} dias respondidos em cada hábito. É estimativa, não garantia.`,
];

function todayFor(ctx: HabitContext): string {
  const ms = Date.parse(ctx.now);
  if (Number.isNaN(ms)) throw validationError('Instante da requisição inválido.');
  return localDateFor(ms, ctx.timezone);
}

const toMask = (days: readonly number[]) => days.reduce((mask, day) => mask | (1 << day), 0);
const fromMask = (mask: number) => [0, 1, 2, 3, 4, 5, 6].filter((day) => (mask & (1 << day)) !== 0);

/** Hábitos vigentes em algum dia do intervalo, com as regras. */
async function loadHabits(ctx: HabitContext, from: string, to: string): Promise<LoadedHabit[]> {
  const rows = (await ctx.db.all(sql`
    SELECT id, name, minimum, position, start_date AS "startDate", end_date AS "endDate", version
    FROM habits
    WHERE start_date <= ${to} AND (end_date IS NULL OR end_date >= ${from})
    ORDER BY position, id LIMIT 200
  `)) as HabitRow[];
  const rules = (await ctx.db.all(sql`
    SELECT habit_id AS "habitId", effective_from AS "effectiveFrom", weight, rest_mask AS "restMask"
    FROM habit_rules LIMIT 5000
  `)) as Array<{ habitId: string; effectiveFrom: string; weight: number; restMask: number }>;
  return rows.map((row) => ({
    ...row,
    rules: rules
      .filter((rule) => rule.habitId === row.id)
      .map((rule) => ({
        effectiveFrom: rule.effectiveFrom,
        weight: rule.weight,
        restDays: fromMask(rule.restMask),
      })),
  }));
}

async function loadLogs(ctx: HabitContext, from: string, to: string) {
  const rows = (await ctx.db.all(sql`
    SELECT habit_id AS "habitId", local_date AS "date", state, version
    FROM habit_logs WHERE local_date >= ${from} AND local_date <= ${to} LIMIT 7000
  `)) as LogRow[];
  return new Map(rows.map((row) => [`${row.habitId}:${row.date}`, row]));
}

const NO_RULE: HabitRule = { effectiveFrom: '0000-00', weight: 1, restDays: [] };

function dayOf(
  habit: LoadedHabit,
  date: string,
  today: string,
  logs: ReadonlyMap<string, LogRow>,
): HabitDayDto {
  const log = logs.get(`${habit.id}:${date}`);
  const rule = habitRuleFor(habit.rules, date.slice(0, 7)) ?? NO_RULE;
  const state: HabitLogState | undefined =
    log === undefined || log.state === 'cleared' ? undefined : log.state;
  return {
    date,
    state: habitDayState(date, today, habit, rule.restDays, state),
    version: log?.version ?? null,
  };
}

export async function getHabitsMonth(ctx: HabitContext, month: string): Promise<HabitsMonthDto> {
  const today = todayFor(ctx);
  const dates = monthDays(month);
  const from = `${month}-01`;
  const to = dates.at(-1) ?? from;
  const habits = await loadHabits(ctx, from, to);
  const logs = await loadLogs(ctx, from, to);
  const items = habits.map((habit) => {
    const rule = habitRuleFor(habit.rules, month) ?? NO_RULE;
    const days = dates.map((date) => dayOf(habit, date, today, logs));
    return {
      habit,
      rule,
      days,
      tally: tallyHabit(
        rule.weight,
        days.map((day) => day.state),
      ),
    };
  });
  return {
    algorithm: HABIT_MONTH_ALGORITHM,
    month,
    today,
    open: isHabitMonthOpen(month, today),
    ...habitMonthScore(items.map((item) => item.tally)),
    excusedUsed: items.flatMap((item) => item.days).filter((day) => day.state === 'excused').length,
    excusedLimit: HABIT_EXCUSED_PER_MONTH,
    habits: items.map(({ habit, rule, days, tally }) => ({
      id: habit.id,
      name: habit.name,
      minimum: habit.minimum,
      weight: rule.weight,
      restDays: [...rule.restDays],
      version: habit.version,
      endDate: habit.endDate,
      done: tally.done,
      missed: tally.missed,
      score: habitScore(tally),
      days,
    })),
    limitations: LIMITATIONS,
  };
}

export async function getHabitsToday(ctx: HabitContext): Promise<HabitsTodayDto> {
  const today = todayFor(ctx);
  const from = addLocalDays(today, -HABIT_PENDING_DAYS);
  const habits = await loadHabits(ctx, from, today);
  const logs = await loadLogs(ctx, from, today);
  const itemsOn = (date: string): HabitTodayItemDto[] =>
    habits
      .map((habit) => ({
        id: habit.id,
        name: habit.name,
        minimum: habit.minimum,
        day: dayOf(habit, date, today, logs),
      }))
      .filter((item) => item.day.state !== 'inactive');
  const earlier = Array.from({ length: HABIT_PENDING_DAYS }, (_, i) => addLocalDays(from, i));
  return {
    today,
    habits: itemsOn(today),
    pending: earlier.flatMap(itemsOn).filter((item) => item.day.state === 'pending'),
  };
}

function base(ctx: HabitContext, request: MutatingRequest) {
  return {
    db: ctx.db,
    subject: ctx.subject,
    method: request.method,
    path: request.path,
    query: request.query,
    clientKey: request.clientKey,
    rawBody: request.rawBody,
    now: ctx.now,
  };
}

function audit(
  ctx: HabitContext,
  entityType: string,
  entityId: string,
  action: 'create' | 'update',
  after: object,
  before?: object,
) {
  return auditStatement({
    entityType,
    entityId,
    action,
    actorType: 'user',
    actorId: ctx.subject,
    ...(before === undefined ? {} : { beforeJson: JSON.stringify(before) }),
    afterJson: JSON.stringify(after),
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
}

/** Hábitos que continuam valendo depois de hoje, inclusive os que ainda vão começar. */
async function activeHabits(
  ctx: HabitContext,
): Promise<Array<{ id: string; name: string; position: number }>> {
  return (await ctx.db.all(sql`
    SELECT id, name, position FROM habits WHERE end_date IS NULL ORDER BY position LIMIT 200
  `)) as Array<{ id: string; name: string; position: number }>;
}

function assertUniqueName(
  active: ReadonlyArray<{ id: string; name: string }>,
  name: string,
  ownId?: string,
): void {
  const wanted = name.toLocaleLowerCase('pt-BR');
  if (active.some((h) => h.id !== ownId && h.name.toLocaleLowerCase('pt-BR') === wanted)) {
    throw conflict('Já existe um hábito ativo com esse nome.');
  }
}

export async function createHabit(
  ctx: HabitContext,
  request: MutatingRequest,
  input: CreateHabitRequest,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  const startDate = input.startDate ?? today;
  let position = 1;
  return executeIdempotent(
    {
      ...base(ctx, request),
      validate: async () => {
        if (!isHabitMonthOpen(startDate.slice(0, 7), today)) {
          throw validationError('O início não pode cair em um mês já encerrado.');
        }
        if (startDate > addLocalDays(today, 366)) {
          throw validationError('O início não pode passar de um ano.');
        }
        const active = await activeHabits(ctx);
        if (active.length >= MAX_ACTIVE_HABITS) {
          throw validationError(`Use no máximo ${MAX_ACTIVE_HABITS} hábitos ativos.`);
        }
        assertUniqueName(active, input.name);
        position = (active.at(-1)?.position ?? 0) + 1;
      },
    },
    ({ opId, now }) => {
      const id = newId();
      return {
        status: 201 as const,
        bodyJson: envelope(ctx.requestId, { id, version: 1 }),
        statements: [
          sql`INSERT INTO habits (id, name, minimum, position, start_date, version, created_operation_id, created_at, updated_at)
            VALUES (${id}, ${input.name}, ${input.minimum}, ${position}, ${startDate}, 1, ${opId}, ${now}, ${now})`,
          sql`INSERT INTO habit_rules (id, habit_id, effective_from, weight, rest_mask, created_at, updated_at)
            VALUES (${newId()}, ${id}, ${startDate.slice(0, 7)}, ${input.weight}, ${toMask(input.restDays)}, ${now}, ${now})`,
          audit(ctx, 'habit', id, 'create', { ...input, startDate, version: 1 }),
        ],
      };
    },
  );
}

export async function updateHabit(
  ctx: HabitContext,
  request: MutatingRequest,
  id: string,
  input: UpdateHabitRequest,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  let existing: LoadedHabit | undefined;
  return executeIdempotent(
    {
      ...base(ctx, request),
      validate: async () => {
        // Inclui hábitos com início futuro: o limite superior é bem além de hoje.
        existing = (await loadHabits(ctx, today, '9999-12-31')).find((h) => h.id === id);
        if (existing === undefined || existing.endDate !== null) {
          throw notFound('Hábito não encontrado.');
        }
        if (existing.version !== expectedVersion) {
          throw conflict('Hábito foi alterado por outra operação.');
        }
        if (input.name !== undefined) assertUniqueName(await activeHabits(ctx), input.name, id);
      },
    },
    ({ opId, now }) => {
      if (existing === undefined) throw notFound('Hábito não encontrado.');
      const version = existing.version + 1;
      // Regra de hábito que ainda vai começar vale desde o mês de início.
      const month = (existing.startDate > today ? existing.startDate : today).slice(0, 7);
      const rule = habitRuleFor(existing.rules, month) ?? NO_RULE;
      const next = {
        name: input.name ?? existing.name,
        minimum: input.minimum ?? existing.minimum,
        weight: input.weight ?? rule.weight,
        restDays: input.restDays ?? rule.restDays,
        endDate: input.archive === true ? today : null,
      };
      return {
        status: 200 as const,
        bodyJson: envelope(ctx.requestId, { id, version }),
        assertChangedAt: [0],
        statements: [
          sql`UPDATE habits SET name = ${next.name}, minimum = ${next.minimum}, end_date = ${next.endDate},
            version = ${version}, updated_operation_id = ${opId}, updated_at = ${now}
            WHERE id = ${id} AND version = ${existing.version}`,
          sql`INSERT INTO habit_rules (id, habit_id, effective_from, weight, rest_mask, created_at, updated_at)
            VALUES (${newId()}, ${id}, ${month}, ${next.weight}, ${toMask(next.restDays)}, ${now}, ${now})
            ON CONFLICT (habit_id, effective_from) DO UPDATE SET weight = excluded.weight,
              rest_mask = excluded.rest_mask, updated_at = excluded.updated_at`,
          audit(
            ctx,
            'habit',
            id,
            'update',
            { ...next, month, version },
            {
              name: existing.name,
              minimum: existing.minimum,
              weight: rule.weight,
              restDays: rule.restDays,
              version: existing.version,
            },
          ),
        ],
      };
    },
  );
}

export async function saveHabitLog(
  ctx: HabitContext,
  request: MutatingRequest,
  habitId: string,
  date: string,
  state: SaveHabitLogRequest['state'],
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  const month = date.slice(0, 7);
  let existing: LogRow | undefined;
  return executeIdempotent(
    {
      ...base(ctx, request),
      validate: async () => {
        if (date > today) throw validationError('Não é possível responder por um dia futuro.');
        if (!isHabitMonthOpen(month, today)) {
          throw validationError('Mês encerrado não aceita alteração.');
        }
        const habit = (await loadHabits(ctx, date, date)).find((h) => h.id === habitId);
        if (habit === undefined) throw notFound('Hábito não encontrado para esse dia.');
        const logs = await loadLogs(ctx, `${month}-01`, `${month}-31`);
        existing = logs.get(`${habitId}:${date}`);
        if (existing?.version !== expectedVersion) {
          throw conflict('O dia foi alterado por outra operação.');
        }
        const excused = [...logs.values()].filter(
          (log) => log.state === 'excused' && !(log.habitId === habitId && log.date === date),
        ).length;
        if (state === 'excused' && excused >= HABIT_EXCUSED_PER_MONTH) {
          throw validationError(
            `As ${HABIT_EXCUSED_PER_MONTH} folgas justificadas do mês já foram usadas.`,
          );
        }
      },
    },
    ({ opId, now }) => {
      const version = (existing?.version ?? 0) + 1;
      return {
        status: existing === undefined ? (201 as const) : (200 as const),
        bodyJson: envelope(ctx.requestId, { habitId, date, state, version }),
        assertChangedAt: [0],
        statements: [
          existing === undefined
            ? sql`INSERT INTO habit_logs (id, habit_id, local_date, state, version, created_operation_id, created_at, updated_at)
                VALUES (${newId()}, ${habitId}, ${date}, ${state}, 1, ${opId}, ${now}, ${now})`
            : sql`UPDATE habit_logs SET state = ${state}, version = ${version},
                updated_operation_id = ${opId}, updated_at = ${now}
                WHERE habit_id = ${habitId} AND local_date = ${date} AND version = ${existing.version}`,
          audit(
            ctx,
            'habit_log',
            `${habitId}:${date}`,
            existing === undefined ? 'create' : 'update',
            { state, version },
            existing === undefined
              ? undefined
              : { state: existing.state, version: existing.version },
          ),
        ],
      };
    },
  );
}
