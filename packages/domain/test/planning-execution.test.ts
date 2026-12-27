import { describe, expect, it } from 'vitest';
import {
  PLANNING_EXECUTION_ALGORITHM_VERSION,
  buildPlanningExecution,
  type DecisionPeriods,
  type DecisionTask,
} from '../src/index.js';

const PERIODS: DecisionPeriods = {
  comparison: 'week',
  label: 'Semana',
  current: { from: '2026-11-23', to: '2026-11-29' },
  previous: { from: '2026-11-16', to: '2026-11-22' },
  currentDays: 7,
  previousDays: 7,
  equivalent: true,
  algorithmVersion: 'decision-period-v2',
};

function baseFacts() {
  return {
    tasksOpen: 0,
    tasksCompleted: 0,
    goalsActive: 0,
    goalsCompleted: 0,
    projectsActive: 0,
    projectsCompleted: 0,
    studyMinutes: 0,
    studySessions: 0,
    timeMinutes: 0,
    timeObservations: 0,
    capacityWeeklyMinutes: null as number | null,
    capacityContingencyPercent: null as number | null,
    weeklyReviewCount: 0,
  };
}

function task(overrides: Partial<DecisionTask> = {}): DecisionTask {
  return {
    id: 'task-1',
    status: 'todo',
    priority: 'medium',
    projectId: null,
    goalId: null,
    dueDate: '2026-11-25',
    estimateMinutes: null,
    completedAt: null,
    updatedAt: '2026-11-20T00:00:00.000Z',
    dependencyIds: [],
    ...overrides,
  };
}

describe('buildPlanningExecution', () => {
  it('retorna insufficient_evidence quando não há planejamento nem execução', () => {
    const result = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [],
      facts: baseFacts(),
    });
    expect(result.algorithmVersion).toBe(PLANNING_EXECUTION_ALGORITHM_VERSION);
    expect(result.items.find((i) => i.id === 'tasks-due-period')?.state).toBe(
      'insufficient_evidence',
    );
    expect(result.items.find((i) => i.id === 'study-recorded')?.state).toBe(
      'insufficient_evidence',
    );
  });

  it('classifica compromissos com prazo como parcialmente/totalmente executados', () => {
    const result = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [
        task({ id: 't1', dueDate: '2026-11-24', status: 'completed' }),
        task({ id: 't2', dueDate: '2026-11-25', status: 'todo' }),
      ],
      facts: { ...baseFacts(), tasksCompleted: 1, tasksOpen: 1 },
    });
    const item = result.items.find((i) => i.id === 'tasks-due-period');
    expect(item?.state).toBe('partially_executed');
    expect(item?.plannedValue).toBe(2);
    expect(item?.executedValue).toBe(1);
    expect(item?.fulfillmentPercent).toBe(50);
    expect(item?.comparable).toBe(true);
    expect(item?.hasExplicitPlan).toBe(true);
  });

  it('não infere plano quando só há execução sem prazo no período', () => {
    const result = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [task({ id: 't1', dueDate: null, status: 'completed' })],
      facts: { ...baseFacts(), tasksCompleted: 1 },
    });
    const item = result.items.find((i) => i.id === 'tasks-due-period');
    expect(item?.state).toBe('not_planned');
    expect(item?.hasExplicitPlan).toBe(false);
    expect(item?.hasExecutionRecord).toBe(true);
  });

  it('distingue capacidade configurada de alocação planejada e suprime percentual em período não equivalente', () => {
    const customPeriods: DecisionPeriods = {
      ...PERIODS,
      comparison: 'month',
      current: { from: '2026-11-01', to: '2026-11-30' },
      previous: { from: '2026-10-01', to: '2026-10-31' },
      currentDays: 30,
      previousDays: 31,
      equivalent: false,
    };
    const result = buildPlanningExecution({
      periods: customPeriods,
      timezone: 'America/Sao_Paulo',
      tasks: [],
      facts: {
        ...baseFacts(),
        capacityWeeklyMinutes: 600,
        timeMinutes: 1200,
        timeObservations: 10,
      },
    });
    const item = result.items.find((i) => i.id === 'capacity-vs-time');
    expect(item?.state).toBe('not_applicable');
    expect(item?.configuredCapacityValue).toBe(600);
    expect(item?.allocatedPlannedValue).toBeNull();
    expect(item?.fulfillmentPercent).toBeNull();
    expect(item?.comparable).toBe(false);
  });

  it('calcula capacidade vs tempo quando período é semanal comparável', () => {
    const result = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [],
      facts: { ...baseFacts(), capacityWeeklyMinutes: 600, timeMinutes: 300, timeObservations: 5 },
    });
    const item = result.items.find((i) => i.id === 'capacity-vs-time');
    expect(item?.state).toBe('partially_executed');
    expect(item?.fulfillmentPercent).toBe(50);
    expect(item?.plannedValue).toBe(600);
    expect(item?.executedValue).toBe(300);
  });

  it('classifica fully_executed e planned_not_executed', () => {
    const fully = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [
        task({ id: 't1', dueDate: '2026-11-24', status: 'completed' }),
        task({ id: 't2', dueDate: '2026-11-25', status: 'completed' }),
      ],
      facts: { ...baseFacts(), tasksCompleted: 2 },
    });
    expect(fully.items.find((i) => i.id === 'tasks-due-period')?.state).toBe('fully_executed');

    const none = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [task({ id: 't1', dueDate: '2026-11-24', status: 'todo' })],
      facts: { ...baseFacts(), tasksOpen: 1 },
    });
    const noneItem = none.items.find((i) => i.id === 'tasks-due-period');
    expect(noneItem?.state).toBe('planned_not_executed');
    expect(noneItem?.fulfillmentPercent).toBe(0);
  });

  it('respeita fronteira do período: tarefa fora do período não conta como planejamento', () => {
    const result = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [
        task({ id: 'before', dueDate: '2026-11-22', status: 'completed' }),
        task({ id: 'after', dueDate: '2026-11-30', status: 'todo' }),
        task({ id: 'inside', dueDate: '2026-11-23', status: 'completed' }),
      ],
      facts: { ...baseFacts(), tasksCompleted: 2 },
    });
    const item = result.items.find((i) => i.id === 'tasks-due-period');
    expect(item?.plannedValue).toBe(1);
    expect(item?.executedValue).toBe(1);
    expect(item?.state).toBe('fully_executed');
  });

  it('não converte ausência de dados em zero enganoso quando não há evidência', () => {
    const result = buildPlanningExecution({
      periods: PERIODS,
      timezone: 'America/Sao_Paulo',
      tasks: [],
      facts: baseFacts(),
    });
    for (const item of result.items) {
      if (item.state === 'insufficient_evidence') {
        expect(item.executedValue === null || item.executedValue === 0).toBe(true);
        // não deve afirmar cumprimento
        expect(item.fulfillmentPercent).toBeNull();
      }
    }
    expect(result.limitations.join(' ')).toContain('Ausência de registro não é convertida em zero');
  });

  it('a limitação da capacidade diz o motivo verdadeiro', () => {
    const limitations = (days: number, minutes: number | null) =>
      buildPlanningExecution({
        periods: { ...PERIODS, currentDays: days },
        timezone: 'America/Sao_Paulo',
        tasks: [],
        facts: { ...baseFacts(), capacityWeeklyMinutes: minutes },
      })
        .items.find((i) => i.id === 'capacity-vs-time')
        ?.limitations.join(' ');
    expect(limitations(7, null)).not.toContain('diferente de 7 dias');
    expect(limitations(7, null)).toContain('Capacidade não configurada');
    expect(limitations(30, 600)).toContain('diferente de 7 dias');
    expect(limitations(7, 600)).not.toMatch(/diferente de 7 dias|não configurada/);
  });
});
