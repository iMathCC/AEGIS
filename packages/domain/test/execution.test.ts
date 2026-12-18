import { describe, expect, it } from 'vitest';
import {
  assertDependencyChange,
  assertDependencyGraph,
  buildExecutionDashboard,
  calculateMilestoneProgress,
  calculateProjectActivity,
  calculateProjectProgress,
  calculateTaskProgress,
  chooseNextAction,
  deriveTaskExecution,
  isOverdue,
  NEXT_ACTION_ALGORITHM,
  PROJECT_ACTIVITY_ALGORITHM,
  TASK_BLOCKING_ALGORITHM,
  type ProjectLike,
  type TaskLike,
} from '../src/execution';

const TODAY = '2026-11-22';

function task(overrides: Partial<TaskLike> = {}): TaskLike {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Tarefa',
    status: 'todo',
    priority: 'medium',
    projectId: null,
    dueDate: null,
    createdAt: '2026-11-20T12:00:00.000Z',
    ...overrides,
  };
}

function project(overrides: Partial<ProjectLike> = {}): ProjectLike {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Projeto',
    status: 'active',
    updatedAt: '2026-11-21T12:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

describe('execução determinística', () => {
  it('exclui canceladas, trata vazio como desconhecido e concluído como 100%', () => {
    expect(calculateTaskProgress([])).toMatchObject({
      percent: null,
      basis: 'none',
      totalTasks: 0,
    });
    expect(
      calculateTaskProgress([
        { status: 'completed' },
        { status: 'cancelled' },
        { status: 'todo' },
        { status: 'todo' },
      ]),
    ).toMatchObject({
      percent: 33,
      basis: 'tasks',
      completedTasks: 1,
      eligibleTasks: 3,
      totalTasks: 4,
    });
    expect(calculateTaskProgress([{ status: 'todo' }], 'completed')).toMatchObject({
      percent: 100,
      basis: 'status',
    });
  });

  it('usa marcos apenas quando não há tarefas elegíveis, sem dupla contagem', () => {
    const result = calculateProjectProgress(
      'active',
      [{ status: 'cancelled' }],
      [{ status: 'completed' }, { status: 'pending' }],
    );
    expect(result).toMatchObject({
      percent: 50,
      basis: 'tasks',
      completedTasks: 1,
      eligibleTasks: 2,
      totalTasks: 2,
    });
    expect(calculateMilestoneProgress([{ status: 'cancelled' }])).toMatchObject({
      percent: null,
      basis: 'none',
    });
  });

  it('valida self-loop, referências e ciclos antes da gravação', () => {
    const ids = ['a', 'b', 'c'];
    expect(() => assertDependencyGraph([['a', 'a']], ids)).toThrow('si mesma');
    expect(() => assertDependencyGraph([['a', 'z']], ids)).toThrow('inexistente');
    expect(() =>
      assertDependencyGraph(
        [
          ['a', 'b'],
          ['b', 'c'],
          ['c', 'a'],
        ],
        ids,
      ),
    ).toThrow('ciclo');
    expect(() =>
      assertDependencyChange(
        'a',
        ['b'],
        [
          ['b', 'a'],
          ['b', 'c'],
        ],
        ids,
      ),
    ).toThrow('ciclo');
    expect(() => assertDependencyChange('a', ['c'], [['b', 'c']], ids)).not.toThrow();
  });

  it('dependência cancelada ou concluída não bloqueia; manual bloqueia', () => {
    const statuses = {
      done: 'completed' as const,
      cancelled: 'cancelled' as const,
      pending: 'todo' as const,
    };
    expect(
      deriveTaskExecution('todo', ['done', 'cancelled'], statuses, TODAY, '2026-11-20'),
    ).toMatchObject({
      dependencyState: 'ready',
      executable: true,
      blockerIds: [],
      overdue: true,
    });
    expect(deriveTaskExecution('todo', ['pending'], statuses, TODAY)).toMatchObject({
      dependencyState: 'blocked',
      executable: false,
      blockerIds: ['pending'],
    });
    expect(deriveTaskExecution('blocked', [], statuses, TODAY)).toMatchObject({
      dependencyState: 'none',
      executable: false,
      reason: 'Tarefa bloqueada manualmente.',
    });
    expect(deriveTaskExecution('todo', ['fora-da-janela'], {}, TODAY)).toMatchObject({
      dependencyState: 'blocked',
      blockerIds: ['fora-da-janela'],
      executable: false,
    });
  });

  it('marca projeto parado e usa apenas datas locais', () => {
    const activity = calculateProjectActivity(
      { status: 'active', updatedAt: '2026-11-01T12:00:00.000Z', completedAt: null },
      [],
      TODAY,
    );
    expect(activity).toMatchObject({
      state: 'stalled',
      daysSinceActivity: 22,
      windowDays: 14,
      algorithmVersion: PROJECT_ACTIVITY_ALGORITHM,
    });
    expect(isOverdue('2026-11-21', TODAY)).toBe(true);
    expect(isOverdue(TODAY, TODAY)).toBe(false);
  });

  it('converte instantes UTC em data local antes de medir atividade e conclusões', () => {
    expect(
      calculateProjectActivity(
        { status: 'active', updatedAt: '2026-11-22T02:00:00.000Z', completedAt: null },
        [],
        '2026-11-21',
        'America/Sao_Paulo',
      ).daysSinceActivity,
    ).toBe(1);
    expect(
      calculateProjectActivity(
        { status: 'active', updatedAt: '2026-11-21T23:00:00.000Z', completedAt: null },
        [],
        '2026-11-22',
        'Asia/Tokyo',
      ).daysSinceActivity,
    ).toBe(1);

    const dashboard = buildExecutionDashboard({
      date: '2026-11-21',
      projects: [],
      tasks: [task({ id: 'done-local', status: 'completed' })],
      milestones: [],
      dependencyIdsByTask: {},
      statusByTaskId: { 'done-local': 'completed' },
      completedAtByTaskId: { 'done-local': '2026-11-22T02:00:00.000Z' },
      timezone: 'America/Sao_Paulo',
    });
    expect(dashboard.signals.completedTasksToday).toBe(1);
  });

  it('escolhe a próxima ação por pontuação e desempate estável com explicação', () => {
    const result = chooseNextAction(
      [
        {
          task: task({ id: 'a', title: 'Baixa', priority: 'low', dueDate: '2026-12-20' }),
          project: project(),
          dependencyState: 'none',
          overdue: false,
        },
        {
          task: task({
            id: 'b',
            title: 'Atrasada crítica',
            priority: 'critical',
            dueDate: '2026-11-20',
          }),
          project: project(),
          dependencyState: 'ready',
          overdue: true,
        },
        {
          task: task({ id: 'c', title: 'Bloqueada', priority: 'critical', dueDate: '2026-11-19' }),
          project: project(),
          dependencyState: 'blocked',
          overdue: true,
        },
      ],
      TODAY,
    );
    expect(result).toMatchObject({
      taskId: 'b',
      score: 95,
      algorithmVersion: NEXT_ACTION_ALGORITHM,
      reasonCodes: ['OVERDUE', 'HIGH_PRIORITY', 'UNBLOCKED'],
    });
    expect(result?.explanation).toContain('prioridade critical');
  });

  it('compõe sinais reais, riscos e progresso sem inferir causalidade', () => {
    const p = project();
    const t1 = task({
      id: 'a',
      title: 'Atrasada',
      projectId: p.id,
      dueDate: '2026-11-20',
      priority: 'high',
    });
    const t2 = task({ id: 'b', title: 'Bloqueada', projectId: p.id, status: 'todo' });
    const completed = task({
      id: 'c',
      title: 'Concluída hoje',
      projectId: p.id,
      status: 'completed',
    });
    const result = buildExecutionDashboard({
      date: TODAY,
      projects: [p],
      tasks: [t1, t2, completed],
      milestones: [],
      dependencyIdsByTask: { b: ['a'] },
      statusByTaskId: { a: 'todo', b: 'todo', c: 'completed' },
      activityByProjectId: {
        [p.id]: calculateProjectActivity(
          p,
          [t1.createdAt, t2.createdAt, '2026-11-22T10:00:00.000Z'],
          TODAY,
        ),
      },
      completedAtByTaskId: { c: '2026-11-22T10:00:00.000Z' },
    });
    expect(result.signals).toEqual({
      activeProjects: 1,
      stalledProjects: 0,
      overdueTasks: 1,
      blockedTasks: 1,
      executableTasks: 1,
      completedTasksToday: 1,
      dueToday: 0,
      overdueMilestones: 0,
      projectsWithoutTasks: 0,
    });
    expect(result.risks.map((risk) => risk.kind)).toEqual(['OVERDUE_TASK', 'BLOCKED_TASK']);
    expect(result.nextAction?.taskId).toBe('a');
    expect(result.projects[0]?.progress.percent).toBe(33);
    expect(result.truncated).toBe(false);
  });

  it('mantém os códigos de bloqueio e progresso versionados', () => {
    expect(TASK_BLOCKING_ALGORITHM).toBe('task-blocking-v1');
    expect(NEXT_ACTION_ALGORITHM).toBe('next-action-v1');
  });
});
