import { describe, expect, it } from 'vitest';
import {
  assertWeekStart,
  normalizeWeeklySelection,
  rankWeeklyCandidates,
  weekRangeFor,
  weeklyCapacityCheck,
  weeklyItemState,
  weeklyProgress,
} from '../src/weekly-plan';

describe('plano semanal (domínio)', () => {
  it('calcula a semana ISO e exige segunda-feira', () => {
    expect(weekRangeFor('2026-12-23')).toEqual({ weekStart: '2026-12-21', weekEnd: '2026-12-27' });
    expect(() => assertWeekStart('2026-12-21')).not.toThrow();
    expect(() => assertWeekStart('2026-12-22')).toThrow();
  });

  it('aceita de 1 a 5 tarefas distintas', () => {
    expect(normalizeWeeklySelection(['a', 'b'])).toEqual(['a', 'b']);
    expect(() => normalizeWeeklySelection([])).toThrow();
    expect(() => normalizeWeeklySelection(['a', 'a'])).toThrow();
    expect(() => normalizeWeeklySelection(['1', '2', '3', '4', '5', '6'])).toThrow();
  });

  it('progresso exclui canceladas e removidas da base e não inventa taxa', () => {
    const states = [
      weeklyItemState({ status: 'completed', deletedAt: null }),
      weeklyItemState({ status: 'todo', deletedAt: null }),
      weeklyItemState({ status: 'cancelled', deletedAt: null }),
      weeklyItemState({ status: 'todo', deletedAt: '2026-12-22T00:00:00.000Z' }),
    ];
    expect(weeklyProgress(states)).toMatchObject({
      planned: 4,
      completed: 1,
      open: 1,
      cancelled: 1,
      removed: 1,
      completionRate: 0.5,
    });
    expect(weeklyProgress(['cancelled']).completionRate).toBeNull();
    expect(weeklyProgress([]).completionRate).toBeNull();
  });

  it('capacidade: over só com prova, unknown sem estimativa ou capacidade', () => {
    expect(weeklyCapacityCheck(600, [300, 200]).status).toBe('within');
    expect(weeklyCapacityCheck(600, [400, 300]).status).toBe('over');
    expect(weeklyCapacityCheck(600, [300, null]).status).toBe('unknown');
    expect(weeklyCapacityCheck(null, [300]).status).toBe('unknown');
    expect(weeklyCapacityCheck(600, [700, null]).status).toBe('over');
  });

  it('ranking determinístico com motivos explícitos', () => {
    const ranked = rankWeeklyCandidates(
      [
        { id: 'c', status: 'todo', priority: 'low', dueDate: null },
        { id: 'a', status: 'todo', priority: 'high', dueDate: '2026-12-23' },
        { id: 'b', status: 'in_progress', priority: 'high', dueDate: null },
        { id: 'd', status: 'todo', priority: 'medium', dueDate: '2026-12-01' },
      ],
      '2026-12-21',
      '2026-12-27',
    );
    expect(ranked.map((r) => r.id)).toEqual(['a', 'd', 'b', 'c']);
    expect(ranked[0]?.reasons).toContain('Vence nesta semana');
    expect(ranked[1]?.reasons).toContain('Prazo vencido');
  });
});
