import { z } from 'zod';
import { TRAINING_TAGS } from './training-tags';

const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Data inválida.');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');
const quarter = z.string().regex(/^\d{4}-T[1-4]$/, 'Trimestre inválido (use AAAA-T1 a AAAA-T4).');
const year = z.string().regex(/^20\d{2}$/, 'Ano inválido.');

export const progressMonthQuerySchema = z.object({ month }).strict();
export const progressYearQuerySchema = z.object({ year }).strict();
export const progressMonthParamSchema = z.object({ month }).strict();

const amount = z.number().int().min(0).max(100_000);
/** `target: 0` retira a meta. Livros são por trimestre; estudo e treino, por mês. */
export const saveTargetRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('study'),
      period: month,
      /** Curso com meta própria; vazio = todo o estudo restante. Em minutos. */
      ref: z.union([z.literal(''), z.uuid()]),
      target: amount,
    })
    .strict(),
  z
    .object({
      kind: z.literal('training'),
      period: month,
      ref: z.enum(TRAINING_TAGS),
      target: z.number().int().min(0).max(31),
    })
    .strict(),
  z
    .object({
      kind: z.literal('books'),
      period: quarter,
      ref: z.literal(''),
      target: z.number().int().min(0).max(200),
    })
    .strict(),
]);
export type SaveTargetRequest = z.infer<typeof saveTargetRequestSchema>;

const reviewText = z.string().trim().max(600);
export const saveMonthReviewRequestSchema = z
  .object({ worked: reviewText, hindered: reviewText, change: reviewText })
  .strict();
export type SaveMonthReviewRequest = z.infer<typeof saveMonthReviewRequestSchema>;

export const createEvidenceRequestSchema = z
  .object({ habitId: z.uuid(), date: localDate, text: z.string().trim().min(1).max(200) })
  .strict();
export type CreateEvidenceRequest = z.infer<typeof createEvidenceRequestSchema>;

/** `early`: cedo demais para projetar. `near`: por pouco (95% a 100% da meta). */
export const targetStatusSchema = z.enum([
  'met',
  'missed',
  'early',
  'above',
  'on',
  'near',
  'below',
]);
export type TargetStatusDto = z.infer<typeof targetStatusSchema>;

export const targetDtoSchema = z.object({
  kind: z.enum(['study', 'training', 'books']),
  period: z.string(),
  ref: z.string(),
  label: z.string(),
  target: z.number().int().positive(),
  /** Meta original, quando foi alterada depois de o período começar. */
  changedFrom: z.number().int().nullable(),
  version: z.number().int().positive(),
  value: z.number().nonnegative(),
  projected: z.number().nullable(),
  status: targetStatusSchema,
  /** Quanto falta por dia (estudo) ou no total, para cumprir; nulo se cumprida ou encerrada. */
  remaining: z.number().nullable(),
  daysLeft: z.number().int().nonnegative(),
});
export type TargetDto = z.infer<typeof targetDtoSchema>;

export const evidenceDtoSchema = z.object({
  id: z.string(),
  habitId: z.string(),
  habitName: z.string(),
  date: localDate,
  text: z.string(),
  version: z.number().int().positive(),
});
export type EvidenceDto = z.infer<typeof evidenceDtoSchema>;

export const monthReviewDtoSchema = z.object({
  worked: z.string(),
  hindered: z.string(),
  change: z.string(),
  version: z.number().int().positive(),
});
export type MonthReviewDto = z.infer<typeof monthReviewDtoSchema>;

export const progressMonthDtoSchema = z.object({
  algorithm: z.string(),
  month,
  today: localDate,
  targets: z.array(targetDtoSchema),
  books: z.object({
    quarter,
    /** Concluídos no trimestre, só livros com data de conclusão. */
    finished: z.number().int().nonnegative(),
    /** Fração já lida dos livros em andamento, com total de páginas informado. */
    partial: z.number().nonnegative(),
    target: targetDtoSchema.nullable(),
    /** Páginas por semana para fechar a cota; nulo sem base de páginas. */
    pagesPerWeek: z.number().int().nullable(),
  }),
  review: monthReviewDtoSchema.nullable(),
  /** Mudança decidida na revisão do mês anterior. */
  previousChange: z.string().nullable(),
  evidence: z.array(evidenceDtoSchema),
  limitations: z.array(z.string()),
});
export type ProgressMonthDto = z.infer<typeof progressMonthDtoSchema>;

export const progressYearDtoSchema = z.object({
  algorithm: z.string(),
  year,
  today: localDate,
  months: z.array(z.object({ month, score: z.number().nullable(), final: z.boolean() })),
  habits: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      done: z.number().int().nonnegative(),
      due: z.number().int().nonnegative(),
      /** Minutos registrados, para hábitos ligados a estudo. */
      minutes: z.number().int().nonnegative().nullable(),
      evidence: evidenceDtoSchema.nullable(),
    }),
  ),
  books: z.object({
    /** Concluídos em cada mês. */
    finished: z.array(z.number().int().nonnegative()).length(12),
    partial: z.number().nonnegative(),
    quarters: z.array(
      z.object({
        quarter,
        target: z.number().int().nonnegative(),
        version: z.number().int().positive().nullable(),
      }),
    ),
    previousYear: z.number().int().nonnegative(),
    projected: z.number().nullable(),
  }),
  limitations: z.array(z.string()),
});
export type ProgressYearDto = z.infer<typeof progressYearDtoSchema>;
