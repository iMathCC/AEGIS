import { sql, type SQL } from 'drizzle-orm';
import { newId } from '@personal-os/db';
import {
  HABIT_CLOSE_DAY,
  HABIT_EXCUSED_PER_MONTH,
  HABIT_MONTH_ALGORITHM,
  HABIT_PENDING_DAYS,
  HABIT_PROJECTION_MIN_DAYS,
  addLocalDays,
  conflict,
  habitClock,
  habitDayState,
  habitMonthScore,
  habitRuleFor,
  habitScore,
  isHabitMonthOpen,
  monthDays,
  notFound,
  tallyHabit,
  validationError,
  weekdayOf,
  type HabitClock,
  type HabitLogState,
  type HabitRule,
  type HabitTally,
} from '@personal-os/domain';
import {
  MAX_ACTIVE_HABITS,
  habitAutoSchema,
  type CreateHabitRequest,
  type HabitAuto,
  type HabitDayDto,
  type HabitTodayItemDto,
  type HabitsMonthDto,
  type HabitsTodayDto,
  type SaveHabitLogRequest,
  type UpdateHabitRequest,
} from '@personal-os/shared';
import { envelope, type MutatingRequest } from '../../lib/route-helpers';
import { operationBase, todayFor, userAudit, type DeclaredContext } from '../operations/declared';
import { executeIdempotent, type IdempotentResult } from '../operations/idempotency';

interface HabitRow {
  id: string;
  name: string;
  minimum: string;
  position: number;
  startDate: string;
  endDate: string | null;
  version: number;
  autoKind: string | null;
  autoRef: string | null;
  autoMinutes: number | null;
}
interface LogRow {
  habitId: string;
  date: string;
  state: SaveHabitLogRequest['state'];
  version: number;
}
interface LoadedHabit extends HabitRow {
  rules: HabitRule[];
  auto: HabitAuto | null;
}

const LIMITATIONS = [
  'A nota de cada hábito é cumpridos ÷ dias exigidos já respondidos; folgas não entram, e um dia de folga cumprido conta a favor.',
  'A nota do mês é a média dos hábitos ponderada pelo peso de cada um.',
  `Dia sem resposta fica pendente por ${HABIT_PENDING_DAYS} dias e depois conta como falta, mas pode ser corrigido até o dia ${HABIT_CLOSE_DAY} do mês seguinte.`,
  `A faixa provável mantém o ritmo atual, com um desvio-padrão, e só aparece com ${HABIT_PROJECTION_MIN_DAYS} dias respondidos em cada hábito. É estimativa, não garantia.`,
];

const toMask = (days: readonly number[]) => days.reduce((mask, day) => mask | (1 << day), 0);
const fromMask = (mask: number) => [0, 1, 2, 3, 4, 5, 6].filter((day) => (mask & (1 << day)) !== 0);

function autoOf(row: HabitRow): HabitAuto | null {
  const parsed = habitAutoSchema.safeParse(
    row.autoKind === 'study'
      ? { kind: 'study', ref: row.autoRef, minutes: row.autoMinutes }
      : { kind: row.autoKind },
  );
  return parsed.success ? parsed.data : null;
}

/** Dias que estudo ou treino já cumprem, como `hábito:data`. Só consulta o que algum hábito usa. */
async function loadAutomatic(
  ctx: DeclaredContext,
  habits: readonly LoadedHabit[],
  from: string,
  to: string,
): Promise<{ days: ReadonlySet<string>; minutes: ReadonlyMap<string, number> }> {
  const days = new Set<string>();
  const minutes = new Map<string, number>();
  const training = habits.filter((habit) => habit.auto?.kind === 'training');
  if (training.length > 0) {
    const rows = (await ctx.db.all(sql`
      SELECT DISTINCT date FROM training_sessions
      WHERE status = 'active' AND date >= ${from} AND date <= ${to} LIMIT 400
    `)) as Array<{ date: string }>;
    for (const { date } of rows) for (const habit of training) days.add(`${habit.id}:${date}`);
  }
  const study = habits.flatMap((habit) =>
    habit.auto?.kind === 'study' ? [{ id: habit.id, auto: habit.auto }] : [],
  );
  if (study.length === 0) return { days, minutes };
  // Curso com hábito próprio não conta também no hábito geral de estudo.
  const claimed = new Set(study.map(({ auto }) => auto.ref));
  const rows = (await ctx.db.all(sql`
    SELECT local_date AS "date", course_id AS "courseId", SUM(duration_minutes) AS "minutes"
    FROM study_sessions
    WHERE deleted_at IS NULL AND local_date >= ${from} AND local_date <= ${to}
    GROUP BY local_date, course_id LIMIT 5000
  `)) as Array<{ date: string; courseId: string | null; minutes: number }>;
  for (const { id, auto } of study) {
    const perDay = new Map<string, number>();
    for (const row of rows) {
      const counts =
        auto.ref === null
          ? row.courseId === null || !claimed.has(row.courseId)
          : row.courseId === auto.ref;
      if (counts) perDay.set(row.date, (perDay.get(row.date) ?? 0) + Number(row.minutes));
    }
    for (const [date, total] of perDay) if (total >= auto.minutes) days.add(`${id}:${date}`);
    minutes.set(
      id,
      [...perDay.values()].reduce((sum, value) => sum + value, 0),
    );
  }
  return { days, minutes };
}

/** Hábitos vigentes em algum dia do intervalo, com as regras. */
async function loadHabits(ctx: DeclaredContext, from: string, to: string): Promise<LoadedHabit[]> {
  const rows = (await ctx.db.all(sql`
    SELECT id, name, minimum, position, start_date AS "startDate", end_date AS "endDate", version,
      auto_kind AS "autoKind", auto_ref AS "autoRef", auto_minutes AS "autoMinutes"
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
    auto: autoOf(row),
    rules: rules
      .filter((rule) => rule.habitId === row.id)
      .map((rule) => ({
        effectiveFrom: rule.effectiveFrom,
        weight: rule.weight,
        restDays: fromMask(rule.restMask),
      })),
  }));
}

async function loadLogs(ctx: DeclaredContext, from: string, to: string) {
  const rows = (await ctx.db.all(sql`
    SELECT habit_id AS "habitId", local_date AS "date", state, version
    FROM habit_logs WHERE local_date >= ${from} AND local_date <= ${to} LIMIT 7000
  `)) as LogRow[];
  return new Map(rows.map((row) => [`${row.habitId}:${row.date}`, row]));
}

const NO_RULE: HabitRule = { effectiveFrom: '0000-00', weight: 1, restDays: [] };

interface DayInputs {
  readonly clock: HabitClock;
  readonly logs: ReadonlyMap<string, LogRow>;
  readonly automatic: ReadonlySet<string>;
}

/** A resposta manual vale mais que a marcação automática. */
function dayOf(
  habit: LoadedHabit,
  date: string,
  weekday: number,
  rule: HabitRule,
  { clock, logs, automatic }: DayInputs,
): HabitDayDto {
  const key = `${habit.id}:${date}`;
  const log = logs.get(key);
  const manual: HabitLogState | undefined =
    log === undefined || log.state === 'cleared' ? undefined : log.state;
  const auto = manual === undefined && automatic.has(key);
  return {
    date,
    state: habitDayState(date, weekday, clock, habit, rule.restDays, auto ? 'done' : manual),
    version: log?.version ?? null,
    auto,
  };
}

interface MonthItem {
  readonly habit: LoadedHabit;
  readonly rule: HabitRule;
  readonly days: HabitDayDto[];
  readonly tally: HabitTally;
}

function monthItems(habits: readonly LoadedHabit[], month: string, inputs: DayInputs): MonthItem[] {
  const dates = monthDays(month).map((date) => ({ date, weekday: weekdayOf(date) }));
  return habits.map((habit) => {
    const rule = habitRuleFor(habit.rules, month) ?? NO_RULE;
    const days = dates.map(({ date, weekday }) => dayOf(habit, date, weekday, rule, inputs));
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
}

/** Lê hábitos, respostas e marcações automáticas do intervalo. */
async function loadRange(ctx: DeclaredContext, from: string, to: string, today: string) {
  const habits = await loadHabits(ctx, from, to);
  const [logs, automatic] = await Promise.all([
    loadLogs(ctx, from, to),
    loadAutomatic(ctx, habits, from, to < today ? to : today),
  ]);
  const inputs: DayInputs = { clock: habitClock(today), logs, automatic: automatic.days };
  return { habits, inputs, minutes: automatic.minutes };
}

export interface HabitsYear {
  readonly months: Array<{ month: string; score: number | null; final: boolean }>;
  readonly habits: Array<{
    id: string;
    name: string;
    done: number;
    due: number;
    minutes: number | null;
  }>;
}

/** Nota de cada mês já iniciado e dias cumpridos no ano, por hábito. */
export async function getHabitsYear(ctx: DeclaredContext, year: string): Promise<HabitsYear> {
  const today = todayFor(ctx);
  const { habits, inputs, minutes } = await loadRange(ctx, `${year}-01-01`, `${year}-12-31`, today);
  const months: HabitsYear['months'] = [];
  const totals = new Map<string, { done: number; due: number }>();
  for (let number = 1; number <= 12; number += 1) {
    const month = `${year}-${String(number).padStart(2, '0')}`;
    if (month > today.slice(0, 7)) {
      months.push({ month, score: null, final: false });
      continue;
    }
    const tallies = monthItems(habits, month, inputs).map(({ habit, tally }) => {
      const total = totals.get(habit.id) ?? { done: 0, due: 0 };
      total.done += tally.done;
      total.due += tally.done + tally.missed;
      totals.set(habit.id, total);
      return tally;
    });
    months.push({
      month,
      score: habitMonthScore(tallies).score,
      final: !isHabitMonthOpen(month, today),
    });
  }
  return {
    months,
    habits: habits.map((habit) => ({
      id: habit.id,
      name: habit.name,
      ...(totals.get(habit.id) ?? { done: 0, due: 0 }),
      minutes: minutes.get(habit.id) ?? null,
    })),
  };
}

export async function getHabitsMonth(ctx: DeclaredContext, month: string): Promise<HabitsMonthDto> {
  const today = todayFor(ctx);
  const { habits, inputs } = await loadRange(
    ctx,
    `${month}-01`,
    monthDays(month).at(-1) ?? month,
    today,
  );
  const items = monthItems(habits, month, inputs);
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
      auto: habit.auto,
      done: tally.done,
      missed: tally.missed,
      score: habitScore(tally),
      days,
    })),
    limitations: LIMITATIONS,
  };
}

export async function getHabitsToday(ctx: DeclaredContext): Promise<HabitsTodayDto> {
  const today = todayFor(ctx);
  const from = addLocalDays(today, -HABIT_PENDING_DAYS);
  const { habits, inputs } = await loadRange(ctx, from, today, today);
  const itemsOn = (date: string): HabitTodayItemDto[] =>
    habits
      .map((habit) => ({
        id: habit.id,
        name: habit.name,
        minimum: habit.minimum,
        day: dayOf(
          habit,
          date,
          weekdayOf(date),
          habitRuleFor(habit.rules, date.slice(0, 7)) ?? NO_RULE,
          inputs,
        ),
      }))
      .filter((item) => item.day.state !== 'inactive');
  const earlier = Array.from({ length: HABIT_PENDING_DAYS }, (_, i) => addLocalDays(from, i));
  return {
    today,
    habits: itemsOn(today),
    pending: earlier.flatMap(itemsOn).filter((item) => item.day.state === 'pending'),
  };
}

/** Hábitos que continuam valendo depois de hoje, inclusive os que ainda vão começar. */
async function activeHabits(
  ctx: DeclaredContext,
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
  // Sem acento nem maiúscula: "Inglês" e "ingles" seriam o mesmo hábito para quem fala com o conector.
  const key = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR');
  const wanted = key(name);
  if (active.some((h) => h.id !== ownId && key(h.name) === wanted)) {
    throw conflict('Já existe um hábito ativo com esse nome.');
  }
}

/** Curso escolhido precisa existir; sem isso o hábito nunca seria marcado, em silêncio. */
async function assertAuto(ctx: DeclaredContext, auto: HabitAuto | null | undefined): Promise<void> {
  if (auto?.kind !== 'study' || auto.ref === null) return;
  const rows = await ctx.db.all(
    sql`SELECT id FROM courses WHERE id = ${auto.ref} AND deleted_at IS NULL LIMIT 1`,
  );
  if (rows.length === 0) throw notFound('Curso não encontrado.');
}

const autoColumns = (auto: HabitAuto | null) => ({
  kind: auto?.kind ?? null,
  ref: auto?.kind === 'study' ? auto.ref : null,
  minutes: auto?.kind === 'study' ? auto.minutes : null,
});

/**
 * Liga a marcação automática de um hábito dentro do lote de outra operação (criar ou editar uma
 * matéria): as duas gravações caem ou ficam juntas. O primeiro comando precisa alterar uma linha.
 */
export function habitAutoStatements(
  ctx: DeclaredContext,
  habit: { readonly id: string; readonly version: number; readonly auto: HabitAuto | null },
  auto: HabitAuto,
  opId: string,
  now: string,
): SQL[] {
  const columns = autoColumns(auto);
  const version = habit.version + 1;
  return [
    sql`UPDATE habits SET auto_kind = ${columns.kind}, auto_ref = ${columns.ref},
      auto_minutes = ${columns.minutes}, version = ${version}, updated_operation_id = ${opId},
      updated_at = ${now}
      WHERE id = ${habit.id} AND version = ${habit.version} AND end_date IS NULL`,
    userAudit(
      ctx,
      'habit',
      habit.id,
      'update',
      { auto, version },
      { auto: habit.auto, version: habit.version },
    ),
  ];
}

export async function createHabit(
  ctx: DeclaredContext,
  request: MutatingRequest,
  input: CreateHabitRequest,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  const startDate = input.startDate ?? today;
  let position = 1;
  return executeIdempotent(
    {
      ...operationBase(ctx, request),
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
        await assertAuto(ctx, input.auto);
        position = (active.at(-1)?.position ?? 0) + 1;
      },
    },
    ({ opId, now }) => {
      const id = newId();
      const auto = autoColumns(input.auto);
      return {
        status: 201 as const,
        bodyJson: envelope(ctx.requestId, { id, version: 1 }),
        statements: [
          sql`INSERT INTO habits (id, name, minimum, position, start_date, auto_kind, auto_ref, auto_minutes, version, created_operation_id, created_at, updated_at)
            VALUES (${id}, ${input.name}, ${input.minimum}, ${position}, ${startDate}, ${auto.kind}, ${auto.ref}, ${auto.minutes}, 1, ${opId}, ${now}, ${now})`,
          sql`INSERT INTO habit_rules (id, habit_id, effective_from, weight, rest_mask, created_at, updated_at)
            VALUES (${newId()}, ${id}, ${startDate.slice(0, 7)}, ${input.weight}, ${toMask(input.restDays)}, ${now}, ${now})`,
          userAudit(ctx, 'habit', id, 'create', { ...input, startDate, version: 1 }),
        ],
      };
    },
  );
}

export async function updateHabit(
  ctx: DeclaredContext,
  request: MutatingRequest,
  id: string,
  input: UpdateHabitRequest,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  const today = todayFor(ctx);
  let existing: LoadedHabit | undefined;
  return executeIdempotent(
    {
      ...operationBase(ctx, request),
      validate: async () => {
        // Inclui hábitos com início futuro: o limite superior é bem além de hoje.
        existing = (await loadHabits(ctx, today, '9999-12-31')).find((h) => h.id === id);
        if (existing === undefined || existing.endDate !== null) {
          throw notFound('Hábito não encontrado.');
        }
        if (existing.version !== expectedVersion) {
          throw conflict('Hábito foi alterado por outra operação.');
        }
        await assertAuto(ctx, input.auto);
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
        auto: input.auto === undefined ? existing.auto : input.auto,
      };
      const auto = autoColumns(next.auto);
      return {
        status: 200 as const,
        bodyJson: envelope(ctx.requestId, { id, version }),
        assertChangedAt: [0],
        statements: [
          sql`UPDATE habits SET name = ${next.name}, minimum = ${next.minimum}, end_date = ${next.endDate},
            auto_kind = ${auto.kind}, auto_ref = ${auto.ref}, auto_minutes = ${auto.minutes},
            version = ${version}, updated_operation_id = ${opId}, updated_at = ${now}
            WHERE id = ${id} AND version = ${existing.version}`,
          sql`INSERT INTO habit_rules (id, habit_id, effective_from, weight, rest_mask, created_at, updated_at)
            VALUES (${newId()}, ${id}, ${month}, ${next.weight}, ${toMask(next.restDays)}, ${now}, ${now})
            ON CONFLICT (habit_id, effective_from) DO UPDATE SET weight = excluded.weight,
              rest_mask = excluded.rest_mask, updated_at = excluded.updated_at`,
          userAudit(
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
  ctx: DeclaredContext,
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
      ...operationBase(ctx, request),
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
          userAudit(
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
