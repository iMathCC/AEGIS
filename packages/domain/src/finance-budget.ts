/**
 * Orçamento mensal por categoria: regras puras, determinísticas e explicáveis.
 * Valores em centavos inteiros; nenhuma estimativa usa IA.
 */
export const FINANCE_BUDGET_ALGORITHM = 'finance-budget-v1';

/** Limite de alerta: a partir de 80% do orçamento já consumido o estado vira "atenção". */
export const BUDGET_WARNING_RATIO = 0.8;

export type BudgetLevel = 'ok' | 'warning' | 'over';

export interface BudgetRow {
  readonly categoryId: string;
  readonly effectiveFrom: string;
  readonly limitCents: number;
}

/**
 * Orçamento em vigor no mês: a linha mais recente com `effectiveFrom <= mês` por categoria.
 * Limite 0 encerra o orçamento (a categoria deixa de ter teto a partir daquele mês).
 */
export function effectiveBudgets<T extends BudgetRow>(rows: readonly T[], month: string): T[] {
  const latest = new Map<string, T>();
  for (const row of rows) {
    if (row.effectiveFrom > month) continue;
    const current = latest.get(row.categoryId);
    if (current === undefined || row.effectiveFrom > current.effectiveFrom) {
      latest.set(row.categoryId, row);
    }
  }
  return [...latest.values()]
    .filter((row) => row.limitCents > 0)
    .sort((a, b) => a.categoryId.localeCompare(b.categoryId));
}

/** Fração do mês já decorrida (0–1) para a data local de hoje; mês passado = 1, futuro = 0. */
export function monthElapsedFraction(month: string, today: string): number {
  const current = today.slice(0, 7);
  if (current > month) return 1;
  if (current < month) return 0;
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return Math.min(1, Number(today.slice(8, 10)) / days);
}

export interface BudgetProgress {
  readonly spentCents: number;
  readonly limitCents: number;
  /** Quanto falta (negativo quando estourou). */
  readonly remainingCents: number;
  readonly ratio: number;
  readonly level: BudgetLevel;
  /** Projeção linear do gasto até o fim do mês; nula quando o ritmo ainda não é confiável. */
  readonly projectedCents: number | null;
  /** O ritmo atual estoura o limite mesmo sem ter estourado ainda. */
  readonly atRisk: boolean;
}

/** Só projeta com pelo menos 20% do mês decorrido e algum gasto: antes disso seria ruído. */
const MIN_ELAPSED_FOR_PROJECTION = 0.2;

export function budgetProgress(
  spentCents: number,
  limitCents: number,
  elapsedFraction: number,
): BudgetProgress {
  if (!Number.isSafeInteger(spentCents) || spentCents < 0) {
    throw new RangeError('Gasto deve ser inteiro não negativo em centavos.');
  }
  if (!Number.isSafeInteger(limitCents) || limitCents <= 0) {
    throw new RangeError('Limite deve ser inteiro positivo em centavos.');
  }
  const ratio = spentCents / limitCents;
  const level: BudgetLevel =
    spentCents > limitCents ? 'over' : ratio >= BUDGET_WARNING_RATIO ? 'warning' : 'ok';
  const reliable =
    elapsedFraction >= MIN_ELAPSED_FOR_PROJECTION && elapsedFraction < 1 && spentCents > 0;
  const projectedCents = reliable ? Math.round(spentCents / elapsedFraction) : null;
  return {
    spentCents,
    limitCents,
    remainingCents: limitCents - spentCents,
    ratio,
    level,
    projectedCents,
    atRisk: level === 'ok' && projectedCents !== null && projectedCents > limitCents,
  };
}
