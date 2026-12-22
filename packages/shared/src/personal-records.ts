import { z } from 'zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (use AAAA-MM-DD).');
const text = (max: number) => z.string().trim().max(max);

export const PERSONAL_RECORD_KINDS = ['opportunity', 'reading_review', 'reading_goal'] as const;
export const personalRecordKindSchema = z.enum(PERSONAL_RECORD_KINDS);
export type PersonalRecordKind = z.infer<typeof personalRecordKindSchema>;

export const OPPORTUNITY_STAGES = [
  'interesse',
  'candidatado',
  'entrevista',
  'proposta',
  'encerrada',
] as const;

export const opportunityDataSchema = z
  .object({
    company: text(120).min(1),
    role: text(120).min(1),
    stage: z.enum(OPPORTUNITY_STAGES),
    appliedOn: date.nullable(),
    nextStepOn: date.nullable(),
    nextStep: text(200).nullable(),
    url: z
      .string()
      .trim()
      .max(500)
      .regex(/^https?:\/\//i, 'Use um endereço http(s).')
      .nullable(),
    notes: text(2000).nullable(),
  })
  .strict();
export type OpportunityData = z.infer<typeof opportunityDataSchema>;

export const readingReviewDataSchema = z
  .object({
    intervalDays: z.number().int().min(1).max(365),
    dueOn: date,
    reviews: z.number().int().min(0).max(10_000),
    lastReviewedOn: date.nullable(),
  })
  .strict();
export type ReadingReviewData = z.infer<typeof readingReviewDataSchema>;

export const readingGoalDataSchema = z
  .object({ pagesPerWeek: z.number().int().min(1).max(10_000) })
  .strict();
export type ReadingGoalData = z.infer<typeof readingGoalDataSchema>;

export const personalRecordParamsSchema = z
  .object({
    kind: personalRecordKindSchema,
    key: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, 'Chave inválida.'),
  })
  .strict();

export const savePersonalRecordRequestSchema = z
  .object({ data: z.record(z.string(), z.unknown()) })
  .strict();
export type SavePersonalRecordRequest = z.infer<typeof savePersonalRecordRequestSchema>;

export const personalRecordsQuerySchema = z.object({ kind: personalRecordKindSchema }).strict();

export const personalRecordDtoSchema = z.object({
  key: z.string(),
  kind: personalRecordKindSchema,
  data: z.record(z.string(), z.unknown()),
  version: z.number().int().positive(),
  updatedAt: z.string(),
});
export type PersonalRecordDto = z.infer<typeof personalRecordDtoSchema>;

/** Valida o conteúdo conforme o tipo; qualquer campo desconhecido é rejeitado. */
export function parsePersonalRecordData(kind: PersonalRecordKind, data: unknown) {
  const schema =
    kind === 'opportunity'
      ? opportunityDataSchema
      : kind === 'reading_review'
        ? readingReviewDataSchema
        : readingGoalDataSchema;
  return schema.safeParse(data);
}
