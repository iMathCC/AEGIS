import { shift } from '@/features/insights/insights';
import type { ReadingSessionLike } from './shelf';

/**
 * Revisão espaçada das notas de leitura: agendamento determinístico e explicável.
 * Intervalos fixos (1, 3, 7, 14, 30, 60, 120 dias); "Esqueci" volta ao início, "Lembrei" avança
 * um degrau, "Fácil" avança dois. Não há modelo estatístico: a regra cabe em uma frase.
 */
export const READING_REVIEW_VERSION = 'reading-review-v1';

export const REVIEW_STEPS = [1, 3, 7, 14, 30, 60, 120] as const;
export type ReviewRating = 'again' | 'good' | 'easy';

export interface ReviewState {
  readonly intervalDays: number;
  readonly dueOn: string;
  readonly reviews: number;
  readonly lastReviewedOn: string | null;
}

export function nextReview(
  state: ReviewState | null,
  rating: ReviewRating,
  today: string,
): ReviewState {
  const current = state === null ? -1 : REVIEW_STEPS.findIndex((d) => d >= state.intervalDays);
  const index = state !== null && current === -1 ? REVIEW_STEPS.length - 1 : current;
  const next =
    rating === 'again' ? 0 : Math.min(REVIEW_STEPS.length - 1, index + (rating === 'easy' ? 2 : 1));
  const intervalDays = REVIEW_STEPS[Math.max(0, next)] ?? 1;
  return {
    intervalDays,
    dueOn: shift(today, intervalDays),
    reviews: (state?.reviews ?? 0) + 1,
    lastReviewedOn: today,
  };
}

export interface NoteLike {
  readonly id: string;
  readonly date: string;
}

/** Notas a revisar hoje: as que têm revisão vencida e as nunca revisadas com 1+ dia de idade. */
export function dueNotes<T extends NoteLike>(
  notes: readonly T[],
  states: ReadonlyMap<string, ReviewState>,
  today: string,
): T[] {
  return notes
    .filter((note) => {
      const state = states.get(note.id);
      return state === undefined ? note.date < today : state.dueOn <= today;
    })
    .sort((a, b) =>
      (states.get(a.id)?.dueOn ?? a.date).localeCompare(states.get(b.id)?.dueOn ?? b.date),
    );
}

export interface GoalProgress {
  readonly weekStart: string;
  readonly pages: number;
  readonly target: number;
  readonly ratio: number;
}

/** Páginas lidas na semana corrente (segunda a domingo) contra a meta semanal. */
export function weeklyGoalProgress(
  sessions: readonly ReadingSessionLike[],
  target: number,
  today: string,
): GoalProgress {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekStart = shift(today, -weekday);
  const pages = sessions
    .filter((s) => s.date >= weekStart && s.date <= today)
    .reduce((sum, s) => sum + (s.pagesRead ?? 0), 0);
  return { weekStart, pages, target, ratio: Math.min(1, pages / target) };
}
