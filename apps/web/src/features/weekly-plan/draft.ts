import type { WeeklyCandidateDto, WeeklyPlanItemDto } from '@personal-os/shared';

export const MAX_WEEKLY_ITEMS = 5;

export interface DraftItem {
  taskId: string;
  title: string;
  priority: string;
  dueDate: string | null;
  estimateMinutes: number | null;
  /** Itens já no plano que foram concluídos continuam editáveis, mas não removíveis sem aviso. */
  state: WeeklyPlanItemDto['state'] | 'candidate';
}

export function draftFromItems(items: readonly WeeklyPlanItemDto[]): DraftItem[] {
  return [...items]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      taskId: item.taskId,
      title: item.title,
      priority: item.priority,
      dueDate: item.dueDate,
      estimateMinutes: item.estimateMinutes,
      state: item.state,
    }));
}

export function addCandidate(
  draft: readonly DraftItem[],
  candidate: WeeklyCandidateDto,
): DraftItem[] {
  if (draft.length >= MAX_WEEKLY_ITEMS || draft.some((i) => i.taskId === candidate.taskId)) {
    return [...draft];
  }
  return [
    ...draft,
    {
      taskId: candidate.taskId,
      title: candidate.title,
      priority: candidate.priority,
      dueDate: candidate.dueDate,
      estimateMinutes: candidate.estimateMinutes,
      state: 'candidate',
    },
  ];
}

export function removeItem(draft: readonly DraftItem[], taskId: string): DraftItem[] {
  return draft.filter((item) => item.taskId !== taskId);
}

export function moveItem(draft: readonly DraftItem[], taskId: string, delta: -1 | 1): DraftItem[] {
  const index = draft.findIndex((item) => item.taskId === taskId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= draft.length) return [...draft];
  const next = [...draft];
  const [moved] = next.splice(index, 1);
  if (moved !== undefined) next.splice(target, 0, moved);
  return next;
}

export function isDirty(
  draft: readonly DraftItem[],
  items: readonly WeeklyPlanItemDto[],
  intention: string,
  savedIntention: string | null,
): boolean {
  const saved = [...items].sort((a, b) => a.position - b.position).map((i) => i.taskId);
  return (
    saved.length !== draft.length ||
    saved.some((id, index) => draft[index]?.taskId !== id) ||
    intention.trim() !== (savedIntention ?? '')
  );
}

export function plannedMinutes(draft: readonly DraftItem[]): { minutes: number; missing: number } {
  return {
    minutes: draft.reduce((sum, item) => sum + (item.estimateMinutes ?? 0), 0),
    missing: draft.filter((item) => item.estimateMinutes === null).length,
  };
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export const STATE_LABELS: Record<string, string> = {
  completed: 'Concluída',
  open: 'Em aberto',
  blocked: 'Bloqueada',
  cancelled: 'Cancelada',
  removed: 'Removida',
  candidate: 'Nova',
};
