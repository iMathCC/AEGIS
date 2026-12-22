import { describe, expect, it } from 'vitest';
import { buildLifeMap, type MapGoal, type MapProject, type MapTask } from '@/features/map/tree';

const goal = (id: string, status = 'active'): MapGoal => ({
  id,
  title: `Meta ${id}`,
  status,
  areaName: 'Área',
});
const project = (id: string, goalIds: string[]): MapProject => ({
  id,
  title: `Proj ${id}`,
  status: 'active',
  goalIds,
});
const task = (
  id: string,
  projectId: string | null,
  goalId: string | null,
  status = 'todo',
): MapTask => ({
  id,
  title: `Tarefa ${id}`,
  status,
  projectId,
  goalId,
});

describe('buildLifeMap', () => {
  it('liga meta → projeto → tarefa e conta concluídas, ignorando canceladas', () => {
    const map = buildLifeMap(
      [goal('g1')],
      [project('p1', ['g1'])],
      [
        task('t1', 'p1', 'g1', 'completed'),
        task('t2', 'p1', 'g1'),
        task('t3', 'p1', 'g1', 'cancelled'),
      ],
    );
    expect(map.goals).toHaveLength(1);
    expect(map.goals[0]?.projects[0]?.tasks).toHaveLength(3);
    expect(map.goals[0]?.count).toEqual({ total: 2, done: 1 });
  });

  it('tarefa ligada só à meta fica direto sob ela', () => {
    const map = buildLifeMap([goal('g1')], [], [task('t1', null, 'g1')]);
    expect(map.goals[0]?.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(map.goals[0]?.count.total).toBe(1);
  });

  it('nunca esconde o que está sem vínculo', () => {
    const map = buildLifeMap([goal('g1')], [project('p1', [])], [task('t1', null, null)]);
    expect(map.looseProjects.map((p) => p.project.id)).toEqual(['p1']);
    expect(map.looseTasks.map((t) => t.id)).toEqual(['t1']);
    expect(map.goals[0]?.projects).toEqual([]);
  });

  it('projeto em duas metas aparece nas duas; meta arquivada vazia some', () => {
    const map = buildLifeMap(
      [goal('g1'), goal('g2'), goal('g3', 'archived')],
      [project('p1', ['g1', 'g2'])],
      [],
    );
    expect(map.goals.map((g) => g.goal.id)).toEqual(['g1', 'g2']);
    expect(map.goals.every((g) => g.projects[0]?.project.id === 'p1')).toBe(true);
  });

  it('sem dados devolve um mapa vazio', () => {
    expect(buildLifeMap([], [], [])).toEqual({ goals: [], looseProjects: [], looseTasks: [] });
  });
});
