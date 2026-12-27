import { describe, expect, it } from 'vitest';
import {
  assertDependencyChange,
  assertDependencyGraph,
  buildExecutionDashboard,
  buildExecutionRisks,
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
  type Activity,
  type ExecutionDashboardInput,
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

const stalled = (days: number) => ({ state: 'stalled', daysSinceActivity: days }) as Activity;

describe('próxima ação: ordem', () => {
  const pick = (tasks: TaskLike[]) =>
    chooseNextAction(
      tasks.map((item) => ({
        task: item,
        project: null,
        dependencyState: 'none',
        overdue: isOverdue(item.dueDate, TODAY),
      })),
      TODAY,
    );

  it.each([
    ['2026-11-21', ['OVERDUE'], 70, 'atrasada'],
    ['2026-11-22', ['DUE_TODAY'], 50, 'vence hoje'],
    ['2026-11-25', ['DUE_SOON'], 30, 'disponível'],
    ['2026-11-26', [], 10, 'disponível'],
    [null, ['NO_DEADLINE'], 5, 'disponível'],
  ])('prazo %s → %j, %d pontos', (dueDate, reasonCodes, score, label) => {
    const action = pick([task({ dueDate })]);
    expect(action).toMatchObject({ reasonCodes, score });
    expect(action?.explanation).toContain(`tarefa ${label}`);
  });

  it('empate de pontos: prazo mais próximo, depois prioridade, depois id', () => {
    const far = task({ id: 'a', dueDate: '2026-12-20' });
    const near = task({ id: 'b', dueDate: '2026-12-10' });
    expect(pick([far, near])?.taskId).toBe('b');
    // 10 (média, sem prazo) - 5 = 5 (baixa, com prazo distante): o prazo decide antes.
    const undated = task({ id: 'a' });
    const low = task({ id: 'z', priority: 'low', dueDate: '2026-12-20' });
    expect(pick([undated, low])?.taskId).toBe('z');
    expect(pick([task({ id: 'b' }), task({ id: 'a' })])?.taskId).toBe('a');
  });

  it('dependências liberadas e projeto parado somam e aparecem na explicação', () => {
    const owner = project();
    const action = chooseNextAction(
      [
        {
          task: task({ projectId: owner.id, priority: 'high' }),
          project: owner,
          dependencyState: 'ready',
          overdue: false,
        },
      ],
      TODAY,
      { [owner.id]: stalled(20) },
    );
    expect(action?.reasonCodes).toEqual([
      'HIGH_PRIORITY',
      'UNBLOCKED',
      'STALLED_PROJECT',
      'NO_DEADLINE',
    ]);
    expect(action?.explanation).toContain('dependências liberadas');
    expect(action?.projectTitle).toBe('Projeto');
  });

  it('sem tarefa executável não há próxima ação', () => {
    expect(pick([task({ status: 'completed' }), task({ status: 'blocked' })])).toBeNull();
  });
});

describe('riscos e painel', () => {
  const input = (over: Partial<ExecutionDashboardInput>): ExecutionDashboardInput => ({
    date: TODAY,
    projects: [],
    tasks: [],
    milestones: [],
    dependencyIdsByTask: {},
    statusByTaskId: {},
    ...over,
  });

  it.each([
    ['2026-11-19', 'medium', 'low'],
    ['2026-11-18', 'medium', 'medium'],
    ['2026-11-21', 'high', 'medium'],
    ['2026-11-07', 'low', 'high'],
    ['2026-11-21', 'critical', 'high'],
  ] as const)('vencida em %s com prioridade %s: gravidade %s', (dueDate, priority, severity) => {
    const [risk] = buildExecutionRisks(input({ tasks: [task({ dueDate, priority })] }));
    expect(risk).toMatchObject({ kind: 'OVERDUE_TASK', severity });
  });

  it('o que já terminou não vira risco; o que trava vira', () => {
    const dueDate = '2026-11-01';
    const milestone = (id: string, status: 'pending' | 'completed' | 'cancelled') => ({
      id,
      title: id,
      status,
      dueDate,
    });
    const risks = buildExecutionRisks(
      input({
        tasks: [
          task({ id: 'feita', status: 'completed', dueDate }),
          task({ id: 'cancelada', status: 'cancelled', dueDate }),
          task({ id: 'travada', status: 'blocked', priority: 'critical' }),
          task({ id: 'espera' }),
        ],
        dependencyIdsByTask: { espera: ['x', 'y'] },
        milestones: [
          milestone('m1', 'pending'),
          milestone('m2', 'completed'),
          milestone('m3', 'cancelled'),
          { ...milestone('m4', 'pending'), dueDate: null },
        ],
        projects: [
          project({ id: 'p1' }),
          project({ id: 'p2', status: 'completed' }),
          project({ id: 'p3', status: 'planned' }),
        ],
        activityByProjectId: { p1: stalled(20), p2: stalled(20) },
      }),
    );
    expect(risks.map((risk) => [risk.kind, risk.entityId, risk.severity])).toEqual([
      ['BLOCKED_TASK', 'travada', 'high'],
      ['BLOCKED_TASK', 'espera', 'medium'],
      ['OVERDUE_MILESTONE', 'm1', 'medium'],
      ['STALLED_PROJECT', 'p1', 'medium'],
    ]);
    expect(risks[1]?.reasons).toEqual(['Aguarda 2 dependências.']);
    expect(risks[3]?.reasons).toEqual(['Sem atividade há 20 dias.']);
  });

  it('lista de riscos tem teto e o painel avisa que foi cortado', () => {
    const tasks = Array.from({ length: 60 }, (_, index) =>
      task({ id: `t${index}`, dueDate: '2026-11-01' }),
    );
    const dashboard = buildExecutionDashboard(input({ tasks }));
    expect(dashboard.risks).toHaveLength(50);
    expect(dashboard.truncated).toBe(true);
    expect(buildExecutionDashboard(input({ truncated: true })).truncated).toBe(true);
    expect(buildExecutionDashboard(input({})).truncated).toBe(false);
  });

  it('instante de conclusão ausente ou inválido não conta como feito hoje', () => {
    const tasks = ['a', 'b', 'c', 'd'].map((id) => task({ id, status: 'completed' }));
    const { signals } = buildExecutionDashboard(
      input({
        tasks,
        completedAtByTaskId: { a: '2026-11-22T10:00:00.000Z', b: null, c: 'ontem' },
      }),
    );
    expect(signals.completedTasksToday).toBe(1);
  });
});

it('atividade: pausado, encerrado e sem data têm estados próprios', () => {
  const state = (over: Partial<ProjectLike>) =>
    calculateProjectActivity(project(over), [null, undefined, ''], TODAY).state;
  expect(state({ status: 'paused' })).toBe('paused');
  expect(state({ status: 'archived' })).toBe('completed');
  expect(state({ status: 'cancelled' })).toBe('completed');
  expect(state({ updatedAt: '' })).toBe('unknown');
  expect(state({ updatedAt: '2026-11-07T12:00:00.000Z' })).toBe('stalled');
});

it('mudança de dependência recusa a própria tarefa e tarefa desconhecida', () => {
  expect(() => assertDependencyChange('a', ['a'], [], ['a'])).toThrow('si mesma');
  expect(() => assertDependencyChange('a', ['x'], [], ['a'])).toThrow('inexistente');
  expect(() =>
    assertDependencyChange(
      'a',
      ['b'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
      ['a', 'b', 'c'],
    ),
  ).not.toThrow();
});
