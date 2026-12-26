import { describe, expect, it } from 'vitest';
import { buildAlerts, MAX_ALERTS, type AlertInput } from '../src/intelligence';

const NOW = Date.parse('2026-11-22T12:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const NO_STUDY = { minutes: 0, sessions: 0, observedDays: 0 };

function input(overrides: Partial<AlertInput> = {}): AlertInput {
  return {
    date: '2026-11-22',
    nowMs: NOW,
    goals: [],
    projects: [],
    tasks: [],
    currentStudy: NO_STUDY,
    previousStudy: NO_STUDY,
    sourcesWithData: ['tasks'],
    truncated: false,
    ...overrides,
  };
}

function goal(overrides: Partial<AlertInput['goals'][number]> = {}): AlertInput['goals'][number] {
  return {
    id: 'g1',
    title: 'Meta',
    status: 'active',
    priority: 3,
    targetDate: null,
    lastUpdatedAt: daysAgo(0),
    progressPercent: null,
    linkedActions: 1,
    ...overrides,
  };
}

function project(
  overrides: Partial<AlertInput['projects'][number]> = {},
): AlertInput['projects'][number] {
  return {
    id: 'p1',
    title: 'Projeto',
    status: 'active',
    lastActivityAt: null,
    daysSinceActivity: null,
    targetDate: null,
    overdueTasks: 0,
    overdueMilestones: 0,
    blockedTasks: 0,
    ...overrides,
  };
}

function task(id: string, overrides: Partial<AlertInput['tasks'][number]> = {}) {
  return {
    id,
    title: id,
    status: 'todo',
    priority: 'medium',
    projectId: null,
    dueDate: null,
    overdue: false,
    blocked: false,
    ...overrides,
  };
}

const summary = (overrides: Partial<AlertInput>) =>
  buildAlerts(input(overrides)).map((alert) => `${alert.code}:${alert.severity}`);

describe('alertas de objetivos', () => {
  it.each([
    [29, []],
    [30, ['GOAL_STALE:medium']],
    [59, ['GOAL_STALE:medium']],
    [60, ['GOAL_STALE:high']],
  ])('sem atualização há %i dias', (days, expected) => {
    expect(summary({ goals: [goal({ lastUpdatedAt: daysAgo(days) })] })).toEqual(expected);
  });

  it('mostra progresso ausente como indisponível, nunca como zero', () => {
    const [withoutProgress] = buildAlerts(input({ goals: [goal({ lastUpdatedAt: daysAgo(30) })] }));
    expect(withoutProgress?.evidence[1]?.value).toBe('indisponível');
    const [withProgress] = buildAlerts(
      input({ goals: [goal({ lastUpdatedAt: daysAgo(30), progressPercent: 0 })] }),
    );
    expect(withProgress?.evidence[1]?.value).toBe('0%');
  });

  it('só cobra ações vinculadas depois de 14 dias', () => {
    const at = (days: number) =>
      summary({ goals: [goal({ linkedActions: 0, lastUpdatedAt: daysAgo(days) })] });
    expect(at(13)).toEqual([]);
    expect(at(14)).toEqual(['GOAL_WITHOUT_ACTIONS:low']);
  });

  it.each([
    ['2026-11-21', 10, []],
    ['2026-11-22', 10, ['GOAL_DUE_SOON_LOW_PROGRESS:high']],
    ['2026-11-25', 10, ['GOAL_DUE_SOON_LOW_PROGRESS:high']],
    ['2026-11-26', 10, ['GOAL_DUE_SOON_LOW_PROGRESS:medium']],
    ['2026-11-29', 49, ['GOAL_DUE_SOON_LOW_PROGRESS:medium']],
    ['2026-11-29', 50, []],
    ['2026-11-30', 10, []],
  ])('prazo em %s com %i%% de progresso', (targetDate, progressPercent, expected) => {
    expect(summary({ goals: [goal({ targetDate, progressPercent })] })).toEqual(expected);
  });

  it.each(['draft', 'achieved', 'cancelled'])('ignora objetivo %s', (status) => {
    expect(
      summary({ goals: [goal({ status, lastUpdatedAt: daysAgo(90), linkedActions: 0 })] }),
    ).toEqual([]);
  });
});

describe('alertas de projetos', () => {
  it.each([
    [{ daysSinceActivity: 14 }, []],
    [{ daysSinceActivity: 15 }, ['PROJECT_STALLED:medium']],
    [{ overdueMilestones: 1 }, ['PROJECT_OVERDUE_WORK:medium']],
    [{ overdueTasks: 4 }, ['PROJECT_OVERDUE_WORK:medium']],
    [{ overdueTasks: 5 }, ['PROJECT_OVERDUE_WORK:high']],
    [{ blockedTasks: 1 }, ['PROJECT_BLOCKED:medium']],
    [{ status: 'completed', overdueTasks: 9, blockedTasks: 9, daysSinceActivity: 99 }, []],
  ])('%o', (overrides, expected) => {
    expect(summary({ projects: [project(overrides)] })).toEqual(expected);
  });
});

describe('alertas de tarefas', () => {
  const overdue = (count: number) =>
    Array.from({ length: count }, (_, index) => task(`t${index}`, { overdue: true }));

  it.each([
    [4, []],
    [5, ['TASK_OVERDUE_ACCUMULATION:medium']],
    [10, ['TASK_OVERDUE_ACCUMULATION:high']],
  ])('%i vencidas', (count, expected) => {
    expect(summary({ tasks: overdue(count) })).toEqual(expected);
  });

  it('bloqueio de tarefa crítica é grave e o título concorda em número', () => {
    const one = buildAlerts(input({ tasks: [task('a', { blocked: true })] }));
    expect(one[0]).toMatchObject({ severity: 'medium', title: '1 tarefa bloqueada' });
    const two = buildAlerts(
      input({
        tasks: [task('a', { blocked: true }), task('b', { blocked: true, priority: 'critical' })],
      }),
    );
    expect(two[0]).toMatchObject({ severity: 'high', title: '2 tarefas bloqueadas' });
  });
});

describe('queda no estudo', () => {
  const study = (previous: number, current: number, observedDays = 3) =>
    buildAlerts(
      input({
        previousStudy: { minutes: previous, sessions: 3, observedDays },
        currentStudy: { minutes: current, sessions: 3, observedDays },
      }),
    );

  it.each([
    [100, 71, undefined], // 29 minutos: abaixo do mínimo absoluto
    [200, 141, undefined], // 29,5%: abaixo do mínimo percentual
    [100, 70, 'medium'],
    [100, 50, 'high'],
    [0, 0, undefined],
    [50, 100, undefined],
  ])('de %i para %i minutos', (previous, current, severity) => {
    expect(study(previous, current)[0]?.severity).toBe(severity);
  });

  it('exige dias observados nas duas janelas e mostra a variação', () => {
    expect(study(100, 10, 2)).toEqual([]);
    expect(study(100, 10)[0]?.evidence[2]).toEqual({
      label: 'Variação percentual',
      value: '90%',
    });
  });
});

describe('conjunto de alertas', () => {
  it('avisa quando não há dados, mas não se a leitura foi truncada', () => {
    expect(summary({ sourcesWithData: [] })).toEqual(['INSUFFICIENT_DATA:low']);
    expect(summary({ sourcesWithData: [], truncated: true })).toEqual([]);
  });

  it('ordena por gravidade, categoria e código, e limita a quantidade', () => {
    expect(
      summary({
        goals: [goal({ lastUpdatedAt: daysAgo(60), linkedActions: 0 })],
        projects: [project({ blockedTasks: 1, overdueTasks: 1 })],
      }),
    ).toEqual([
      'GOAL_STALE:high',
      'PROJECT_BLOCKED:medium',
      'PROJECT_OVERDUE_WORK:medium',
      'GOAL_WITHOUT_ACTIONS:low',
    ]);
    const many = Array.from({ length: 30 }, (_, index) =>
      project({ id: `p${index}`, blockedTasks: 1 }),
    );
    expect(buildAlerts(input({ projects: many }))).toHaveLength(MAX_ALERTS);
  });

  it('recusa data de referência inválida', () => {
    expect(() => buildAlerts(input({ date: '2026-02-30' }))).toThrow(
      'Data de referência inválida.',
    );
  });
});
