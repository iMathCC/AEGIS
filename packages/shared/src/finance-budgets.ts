import { z } from 'zod';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');

export const financeBudgetsQuerySchema = z.object({ month }).strict();

export const saveFinanceBudgetRequestSchema = z
  .object({
    month,
    /** Centavos. 0 encerra o orçamento da categoria a partir do mês informado. */
    limitCents: z.number().int().min(0).max(10_000_000_000_000),
  })
  .strict();
export type SaveFinanceBudgetRequest = z.infer<typeof saveFinanceBudgetRequestSchema>;

export const financeBudgetLevelSchema = z.enum(['ok', 'warning', 'over']);

export const financeBudgetDtoSchema = z.object({
  categoryId: z.string(),
  limitCents: z.number().int().positive(),
  /** Mês em que esta linha passou a valer; igual ao consultado quando foi definida nele. */
  effectiveFrom: month,
  version: z.number().int().positive(),
  spentCents: z.number().int().nonnegative(),
  remainingCents: z.number().int(),
  ratio: z.number().nonnegative(),
  level: financeBudgetLevelSchema,
  projectedCents: z.number().int().nullable(),
  atRisk: z.boolean(),
});
export type FinanceBudgetDto = z.infer<typeof financeBudgetDtoSchema>;

export const financeBudgetsDtoSchema = z.object({
  algorithm: z.string(),
  month,
  elapsedFraction: z.number().min(0).max(1),
  budgets: z.array(financeBudgetDtoSchema),
  limitations: z.array(z.string()),
});
export type FinanceBudgetsDto = z.infer<typeof financeBudgetsDtoSchema>;
