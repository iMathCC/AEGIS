import { describe, expect, it } from 'vitest';
import { deriveAttention, isoWeekdayOf, type AttentionInput } from '@/features/today/attention';

const plan = {
  plan: { id: 'p', intention: null, version: 1, updatedAt: '2026-12-21T10:00:00.000Z' },
  progress: {
    planned: 3,
    completed: 1,
    open: 2,
    blocked: 0,
    cancelled: 0,
    removed: 0,
    completionRate: 0.33,
  },
  capacity: {
    weeklyMinutes: 600,
    plannedMinutes: 300,
    unestimatedCount: 0,
    status: 'within' as const,
  },
};

function input(overrides: Partial<AttentionInput> = {}): AttentionInput {
  return {
    signals: { overdueTasks: 0, blockedTasks: 0, dueToday: 0 },
    weeklyPlan: plan,
    stalledProjects: 0,
    isoWeekday: 2,
    ...overrides,
  };
}

describe('deriveAttention', () => {
  it('não inventa pendências quando está tudo em ordem', () => {
    expect(deriveAttention(input())).toEqual([]);
  });

  it('não afirma nada sem leitura (dados indisponíveis)', () => {
    expect(deriveAttention(input({ signals: null, weeklyPlan: null }))).toEqual([]);
  });

  it('atrasos vêm primeiro e usam singular/plural', () => {
    const one = deriveAttention(
      input({ signals: { overdueTasks: 1, blockedTasks: 0, dueToday: 0 } }),
    );
    expect(one[0]).toMatchObject({ id: 'overdue', severity: 'high', title: '1 tarefa atrasada' });
    const many = deriveAttention(
      input({ signals: { overdueTasks: 3, blockedTasks: 2, dueToday: 0 } }),
    );
    expect(many.map((i) => i.id)).toEqual(['overdue', 'blocked']);
    expect(many[0]?.title).toBe('3 tarefas atrasadas');
  });

  it('semana sem plano: urgente no começo da semana, média depois', () => {
    expect(
      deriveAttention(input({ weeklyPlan: { ...plan, plan: null }, isoWeekday: 1 }))[0],
    ).toMatchObject({
      id: 'week-unplanned',
      severity: 'high',
    });
    expect(
      deriveAttention(input({ weeklyPlan: { ...plan, plan: null }, isoWeekday: 5 }))[0]?.severity,
    ).toBe('medium');
  });

  it('capacidade excedida e prioridades bloqueadas aparecem só com plano', () => {
    const over = deriveAttention(
      input({
        weeklyPlan: {
          ...plan,
          capacity: { ...plan.capacity, plannedMinutes: 900, status: 'over' },
          progress: { ...plan.progress, blocked: 1 },
        },
      }),
    );
    expect(over.map((i) => i.id)).toEqual(['capacity-over', 'week-blocked']);
    expect(
      deriveAttention(input({ weeklyPlan: { ...plan, plan: null } })).some(
        (i) => i.id === 'capacity-over',
      ),
    ).toBe(false);
  });

  it('ordena por severidade preservando a ordem das regras', () => {
    const result = deriveAttention(
      input({
        signals: { overdueTasks: 2, blockedTasks: 1, dueToday: 0 },
        weeklyPlan: { ...plan, plan: null },
        stalledProjects: 1,
        isoWeekday: 6,
      }),
    );
    expect(result.map((i) => i.id)).toEqual([
      'overdue',
      'week-unplanned',
      'blocked',
      'stalled-projects',
    ]);
  });

  it('calcula o dia ISO da data local', () => {
    expect(isoWeekdayOf('2026-12-21')).toBe(1);
    expect(isoWeekdayOf('2026-12-27')).toBe(7);
  });
});
