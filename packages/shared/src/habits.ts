import { z } from 'zod';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Data inválida.');

export const MAX_ACTIVE_HABITS = 8;

const name = z.string().trim().min(1).max(60);
const minimum = z.string().trim().max(120);
const weight = z.number().int().min(1).max(5);
/** 0 = domingo … 6 = sábado. Folga nos sete dias deixaria o hábito sem dia exigido. */
const restDays = z
  .array(z.number().int().min(0).max(6))
  .max(6)
  .refine((days) => new Set(days).size === days.length, 'Dias repetidos.');

/**
 * Marcação automática a partir de outro registro. `study`: minutos no dia, de um curso (`ref`) ou
 * de todo o estudo sem hábito próprio. `training`: qualquer sessão no dia.
 */
export const habitAutoSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('study'),
      ref: z.uuid().nullable(),
      minutes: z.number().int().min(1).max(1440),
    })
    .strict(),
  z.object({ kind: z.literal('training') }).strict(),
]);
export type HabitAuto = z.infer<typeof habitAutoSchema>;

export const habitsMonthQuerySchema = z.object({ month }).strict();
export const habitLogParamsSchema = z.object({ id: z.uuid(), date: localDate }).strict();

export const createHabitRequestSchema = z
  .object({
    name,
    minimum: minimum.default(''),
    weight: weight.default(1),
    restDays: restDays.default([]),
    /** Primeiro dia que conta; padrão: hoje no fuso da conta. */
    startDate: localDate.optional(),
    auto: habitAutoSchema.nullable().default(null),
  })
  .strict();
export type CreateHabitRequest = z.infer<typeof createHabitRequestSchema>;
/** Corpo aceito pela API, com os campos que têm valor padrão opcionais. */
export type CreateHabitInput = z.input<typeof createHabitRequestSchema>;

export const updateHabitRequestSchema = z
  .object({
    name: name.optional(),
    minimum: minimum.optional(),
    weight: weight.optional(),
    restDays: restDays.optional(),
    auto: habitAutoSchema.nullable().optional(),
    /** Encerra o hábito hoje; o histórico permanece. */
    archive: z.literal(true).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos uma alteração.');
export type UpdateHabitRequest = z.infer<typeof updateHabitRequestSchema>;

/** `cleared` desfaz a resposta do dia sem apagar a linha. */
export const saveHabitLogRequestSchema = z
  .object({ state: z.enum(['done', 'missed', 'excused', 'cleared']) })
  .strict();
export type SaveHabitLogRequest = z.infer<typeof saveHabitLogRequestSchema>;

export const habitDayStateSchema = z.enum([
  'done',
  'missed',
  'excused',
  'rest',
  'pending',
  'open',
  'upcoming',
  'inactive',
]);
export type HabitDayStateDto = z.infer<typeof habitDayStateSchema>;

const dayDto = z.object({
  date: localDate,
  state: habitDayStateSchema,
  /** Versão do registro do dia, para `If-Match`; nula quando ainda não há registro. */
  version: z.number().int().positive().nullable(),
  /** Feito por outro registro (estudo ou treino), sem resposta manual. */
  auto: z.boolean(),
});
export type HabitDayDto = z.infer<typeof dayDto>;

export const habitMonthItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  minimum: z.string(),
  weight,
  restDays: z.array(z.number().int()),
  version: z.number().int().positive(),
  endDate: localDate.nullable(),
  auto: habitAutoSchema.nullable(),
  done: z.number().int().nonnegative(),
  missed: z.number().int().nonnegative(),
  score: z.number().min(0).max(10).nullable(),
  days: z.array(dayDto),
});
export type HabitMonthItemDto = z.infer<typeof habitMonthItemSchema>;

export const habitsMonthDtoSchema = z.object({
  algorithm: z.string(),
  month,
  today: localDate,
  /** Falso depois do dia 5 do mês seguinte: a nota é definitiva. */
  open: z.boolean(),
  score: z.number().nullable(),
  best: z.number().nullable(),
  projected: z.object({ low: z.number(), high: z.number() }).nullable(),
  excusedUsed: z.number().int().nonnegative(),
  excusedLimit: z.number().int().nonnegative(),
  habits: z.array(habitMonthItemSchema),
  limitations: z.array(z.string()),
});
export type HabitsMonthDto = z.infer<typeof habitsMonthDtoSchema>;

const todayItem = z.object({
  id: z.string(),
  name: z.string(),
  minimum: z.string(),
  day: dayDto,
});
export const habitsTodayDtoSchema = z.object({
  today: localDate,
  habits: z.array(todayItem),
  /** Dias anteriores sem resposta que ainda não viraram falta, do mais antigo ao mais novo. */
  pending: z.array(todayItem),
});
export type HabitsTodayDto = z.infer<typeof habitsTodayDtoSchema>;
export type HabitTodayItemDto = z.infer<typeof todayItem>;
