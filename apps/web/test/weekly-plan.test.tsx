import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { WeeklyCandidateDto, WeeklyPlanDto } from '@personal-os/shared';
import {
  addCandidate,
  draftFromItems,
  isDirty,
  moveItem,
  plannedMinutes,
  removeItem,
} from '@/features/weekly-plan/draft';
import { WeeklyPrioritiesView } from '@/features/weekly-plan/WeeklyPriorities';

const candidate = (id: string, estimate: number | null = null): WeeklyCandidateDto => ({
  taskId: id,
  title: `Tarefa ${id}`,
  status: 'todo',
  priority: 'high',
  dueDate: null,
  estimateMinutes: estimate,
  score: 30,
  reasons: ['Prioridade high'],
});

function plan(overrides: Partial<WeeklyPlanDto> = {}): WeeklyPlanDto {
  return {
    algorithm: 'weekly-plan-v1',
    weekStart: '2026-12-21',
    weekEnd: '2026-12-27',
    timezone: 'America/Sao_Paulo',
    plan: null,
    items: [],
    progress: {
      planned: 0,
      completed: 0,
      open: 0,
      blocked: 0,
      cancelled: 0,
      removed: 0,
      completionRate: null,
    },
    capacity: { weeklyMinutes: null, plannedMinutes: 0, unestimatedCount: 0, status: 'unknown' },
    candidates: [],
    limitations: [],
    ...overrides,
  };
}

describe('rascunho do plano semanal', () => {
  it('limita a 5, impede duplicatas e reordena', () => {
    let draft = draftFromItems([]);
    for (const id of ['1', '2', '3', '4', '5', '6']) draft = addCandidate(draft, candidate(id));
    expect(draft.map((i) => i.taskId)).toEqual(['1', '2', '3', '4', '5']);
    expect(addCandidate(draft, candidate('1')).length).toBe(5);
    expect(moveItem(draft, '3', -1).map((i) => i.taskId)).toEqual(['1', '3', '2', '4', '5']);
    expect(moveItem(draft, '1', -1).map((i) => i.taskId)).toEqual(['1', '2', '3', '4', '5']);
    expect(removeItem(draft, '2').map((i) => i.taskId)).toEqual(['1', '3', '4', '5']);
  });

  it('detecta alteração e soma estimativas sem inventar tempo', () => {
    const draft = addCandidate(addCandidate([], candidate('a', 60)), candidate('b'));
    expect(plannedMinutes(draft)).toEqual({ minutes: 60, missing: 1 });
    expect(isDirty(draft, [], '', null)).toBe(true);
    expect(isDirty([], [], '  ', null)).toBe(false);
  });
});

describe('prioridades da semana (cartão)', () => {
  it('sem plano orienta a planejar e não afirma progresso', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <WeeklyPrioritiesView data={plan()} />
      </MemoryRouter>,
    );
    expect(html).toContain('Nenhum plano para esta semana');
    expect(html).toContain('Planejar a semana');
    expect(html).not.toContain('%');
  });

  it('com plano mostra estados e progresso real', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <WeeklyPrioritiesView
          data={plan({
            plan: { id: 'p', intention: 'Foco', version: 1, updatedAt: '2026-12-21T10:00:00.000Z' },
            items: [
              {
                taskId: 'a',
                position: 1,
                title: 'Escrever relatório',
                state: 'completed',
                taskStatus: 'completed',
                priority: 'high',
                dueDate: null,
                estimateMinutes: null,
                completedAt: '2026-12-22T10:00:00.000Z',
              },
              {
                taskId: 'b',
                position: 2,
                title: 'Treinar',
                state: 'open',
                taskStatus: 'todo',
                priority: 'medium',
                dueDate: null,
                estimateMinutes: null,
                completedAt: null,
              },
            ],
            progress: {
              planned: 2,
              completed: 1,
              open: 1,
              blocked: 0,
              cancelled: 0,
              removed: 0,
              completionRate: 0.5,
            },
          })}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Escrever relatório');
    expect(html).toContain('Concluída');
    expect(html).toContain('1 de 2 concluídas');
    expect(html).toContain('50%');
    expect(html).toContain('Ajustar plano');
  });

  it('na revisão (sem link) explica a ausência de plano', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <WeeklyPrioritiesView data={plan()} showLink={false} />
      </MemoryRouter>,
    );
    expect(html).toContain('não há comparação planejado × executado');
    expect(html).not.toContain('Planejar a semana');
  });
});
