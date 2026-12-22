import { checkInDays, shift, weeklyBuckets, type SessionLike } from '@/features/insights/insights';

/**
 * Fatos da semana nas áreas da vida (finanças, treino, saúde). Calculado na hora a partir
 * dos registros; o snapshot salvo da revisão não muda. Ausência de registro é dita como
 * "sem registro", nunca como zero real.
 */
export const LIFE_WEEK_VERSION = 'life-week-v1';

export interface FinanceWeekInput {
  readonly incomeCents: number;
  readonly expenseCents: number;
  readonly records: number;
}

export interface BudgetAlertInput {
  readonly categoryId: string;
  readonly level: 'ok' | 'warning' | 'over';
  readonly atRisk: boolean;
}

export interface LifeWeekFacts {
  readonly finance: {
    readonly hasRecords: boolean;
    readonly incomeCents: number;
    readonly expenseCents: number;
    readonly netCents: number;
    /** Variação da despesa contra a semana anterior; `null` sem registros na anterior. */
    readonly expenseDeltaCents: number | null;
    readonly budgetAlerts: readonly BudgetAlertInput[];
  };
  readonly training: {
    readonly sessions: number;
    readonly minutes: number;
    readonly previousSessions: number;
    readonly previousMinutes: number;
  };
  readonly health: {
    /** Dias da semana (de 7) com algum registro de saúde. */
    readonly daysWithRecords: number;
    readonly metricsLogged: number;
  };
}

export function buildLifeWeek(input: {
  readonly weekStart: string;
  readonly financeCurrent: FinanceWeekInput;
  readonly financePrevious: FinanceWeekInput;
  readonly budgets: readonly BudgetAlertInput[];
  readonly sessions: readonly SessionLike[];
  readonly healthObservations: readonly { readonly date: string; readonly metricKey: string }[];
}): LifeWeekFacts {
  const weekEnd = shift(input.weekStart, 6);
  const [previous, current] = weeklyBuckets(input.sessions, weekEnd, 2) as [
    ReturnType<typeof weeklyBuckets>[number],
    ReturnType<typeof weeklyBuckets>[number],
  ];
  const inWeek = input.healthObservations.filter(
    (o) => o.date >= input.weekStart && o.date <= weekEnd,
  );
  const cur = input.financeCurrent;
  const prev = input.financePrevious;
  return {
    finance: {
      hasRecords: cur.records > 0,
      incomeCents: cur.incomeCents,
      expenseCents: cur.expenseCents,
      netCents: cur.incomeCents - cur.expenseCents,
      expenseDeltaCents:
        cur.records > 0 && prev.records > 0 ? cur.expenseCents - prev.expenseCents : null,
      budgetAlerts: input.budgets.filter((b) => b.level !== 'ok' || b.atRisk),
    },
    training: {
      sessions: current.sessions,
      minutes: current.minutes,
      previousSessions: previous.sessions,
      previousMinutes: previous.minutes,
    },
    health: {
      daysWithRecords: checkInDays(
        inWeek.map((o) => o.date),
        weekEnd,
        7,
      ),
      metricsLogged: new Set(inWeek.map((o) => o.metricKey)).size,
    },
  };
}
