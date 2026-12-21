import { validationError } from './errors';
import { shiftLocalDate, weekStartFor } from './studies';

export const WEEKLY_PLAN_ALGORITHM = 'weekly-plan-v1';
export const WEEKLY_PLAN_MIN_ITEMS = 1;
export const WEEKLY_PLAN_MAX_ITEMS = 5;

export function weekRangeFor(localDate: string): { weekStart: string; weekEnd: string } {
  const weekStart = weekStartFor(localDate);
  return { weekStart, weekEnd: shiftLocalDate(weekStart, 6) };
}

/** `weekStart` precisa ser uma segunda-feira; evita planos em dias avulsos. */
export function assertWeekStart(weekStart: string): void {
  if (weekStartFor(weekStart) !== weekStart) {
    throw validationError('A semana deve começar em uma segunda-feira.');
  }
}

/** 1 a 5 tarefas distintas, na ordem de prioridade escolhida. */
export function normalizeWeeklySelection(taskIds: readonly string[]): string[] {
  const unique = [...new Set(taskIds)];
  if (unique.length !== taskIds.length) throw validationError('Tarefas repetidas no plano.');
  if (unique.length < WEEKLY_PLAN_MIN_ITEMS || unique.length > WEEKLY_PLAN_MAX_ITEMS) {
    throw validationError(
      `Escolha de ${WEEKLY_PLAN_MIN_ITEMS} a ${WEEKLY_PLAN_MAX_ITEMS} prioridades para a semana.`,
    );
  }
  return unique;
}

export type WeeklyItemState = 'completed' | 'open' | 'blocked' | 'cancelled' | 'removed';

export function weeklyItemState(task: {
  status: string;
  deletedAt: string | null;
}): WeeklyItemState {
  if (task.deletedAt !== null) return 'removed';
  if (task.status === 'completed') return 'completed';
  if (task.status === 'cancelled') return 'cancelled';
  if (task.status === 'blocked') return 'blocked';
  return 'open';
}

export interface WeeklyProgress {
  planned: number;
  completed: number;
  open: number;
  blocked: number;
  cancelled: number;
  removed: number;
  /** Concluídas sobre as que ainda são válidas (canceladas/removidas saem da base). */
  completionRate: number | null;
}

export function weeklyProgress(states: readonly WeeklyItemState[]): WeeklyProgress {
  const count = (state: WeeklyItemState) => states.filter((s) => s === state).length;
  const completed = count('completed');
  const open = count('open');
  const blocked = count('blocked');
  const base = completed + open + blocked;
  return {
    planned: states.length,
    completed,
    open,
    blocked,
    cancelled: count('cancelled'),
    removed: count('removed'),
    completionRate: base === 0 ? null : Math.round((completed / base) * 100) / 100,
  };
}

export type WeeklyCapacityStatus = 'within' | 'over' | 'unknown';

export interface WeeklyCapacityCheck {
  weeklyMinutes: number | null;
  plannedMinutes: number;
  unestimatedCount: number;
  status: WeeklyCapacityStatus;
}

/**
 * Compara estimativas informadas com a capacidade ativa. Sem capacidade, ou com
 * tarefas sem estimativa, o resultado é `unknown` quando não houver prova de excesso:
 * nunca inventa tempo para tarefas sem estimativa.
 */
export function weeklyCapacityCheck(
  weeklyMinutes: number | null,
  estimates: ReadonlyArray<number | null>,
): WeeklyCapacityCheck {
  const plannedMinutes = estimates.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const unestimatedCount = estimates.filter((value) => value === null).length;
  let status: WeeklyCapacityStatus = 'unknown';
  if (weeklyMinutes !== null) {
    if (plannedMinutes > weeklyMinutes) status = 'over';
    else if (unestimatedCount === 0) status = 'within';
  }
  return { weeklyMinutes, plannedMinutes, unestimatedCount, status };
}

export interface WeeklyCandidateInput {
  id: string;
  status: string;
  priority: string;
  dueDate: string | null;
}

export interface WeeklyCandidateScore {
  id: string;
  score: number;
  reasons: string[];
}

const PRIORITY_POINTS: Record<string, number> = { critical: 40, high: 30, medium: 15, low: 5 };

/**
 * Sugestão determinística e explicável (peso fixo; não é recomendação causal).
 * Ordem estável: pontuação decrescente, depois data de entrega e id.
 */
export function rankWeeklyCandidates(
  tasks: readonly WeeklyCandidateInput[],
  weekStart: string,
  weekEnd: string,
): WeeklyCandidateScore[] {
  return tasks
    .map((task) => {
      let score = PRIORITY_POINTS[task.priority] ?? 0;
      const reasons = [`Prioridade ${task.priority}`];
      if (task.dueDate !== null) {
        if (task.dueDate < weekStart) {
          score += 40;
          reasons.push('Prazo vencido');
        } else if (task.dueDate <= weekEnd) {
          score += 30;
          reasons.push('Vence nesta semana');
        }
      }
      if (task.status === 'in_progress') {
        score += 15;
        reasons.push('Já em andamento');
      }
      return { id: task.id, score, reasons, due: task.dueDate ?? '9999-12-31' };
    })
    .sort((a, b) => b.score - a.score || a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
    .map(({ id, score, reasons }) => ({ id, score, reasons }));
}
