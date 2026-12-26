import { describe, expect, it } from 'vitest';
import {
  analyzeTradeoffs,
  assertCyclePeriod,
  assertCycleTransition,
  assertWeights,
  buildQuarterlyReviewSnapshot,
  calculateCapacity,
  compareScenarios,
  cyclesOverlap,
  DEFAULT_PLANNING_WEIGHTS,
  prioritizeItems,
  SCENARIO_LIMITATIONS,
  simulateScenario,
  type CapacityCommitment,
  type PrioritizationItem,
  type ScenarioBase,
} from '../src/planning';

const WEEK = '2026-11-23';
const OTHER_WEEK = '2026-11-30';

function commitment(overrides: Partial<CapacityCommitment> = {}): CapacityCommitment {
  return {
    id: 'task-1',
    title: 'Tarefa real',
    areaId: 'area-a',
    projectId: null,
    goalId: null,
    estimateMinutes: 120,
    status: 'todo',
    blocked: false,
    ...overrides,
  };
}

function item(overrides: Partial<PrioritizationItem> = {}): PrioritizationItem {
  return {
    id: 'goal-1',
    title: 'Meta real',
    kind: 'goal',
    declaredPriority: 3,
    importance: 4,
    dueDate: '2026-12-15',
    today: WEEK,
    progressPercent: 20,
    pendingDependencies: 1,
    minutes: 120,
    availableMinutes: 240,
    risk: 2,
    contribution: 4,
    ...overrides,
  };
}

function base(): ScenarioBase {
  return {
    today: WEEK,
    weekStart: WEEK,
    weeklyMinutes: 600,
    contingencyPercent: 10,
    commitments: [commitment()],
    allocations: [{ areaId: 'area-a', percent: 100 }],
    unavailability: [],
    items: [item()],
  };
}

describe('motor de planejamento', () => {
  it('valida períodos e transições de ciclo', () => {
    expect(() => assertCyclePeriod(WEEK, '2026-11-22')).toThrow();
    expect(() => assertCyclePeriod(WEEK, OTHER_WEEK)).not.toThrow();
    // Intervalos fechados: ciclos que compartilham a data limite são incompatíveis.
    expect(
      cyclesOverlap(
        { startDate: WEEK, endDate: '2026-12-20' },
        { startDate: '2026-12-20', endDate: '2027-01-10' },
      ),
    ).toBe(true);
    expect(
      cyclesOverlap(
        { startDate: WEEK, endDate: '2026-12-19' },
        { startDate: '2026-12-20', endDate: '2027-01-10' },
      ),
    ).toBe(false);
    expect(
      cyclesOverlap(
        { startDate: WEEK, endDate: '2026-12-20' },
        { startDate: '2026-12-19', endDate: '2027-01-10' },
      ),
    ).toBe(true);
    expect(() => assertCycleTransition('planned', 'active')).not.toThrow();
    expect(() => assertCycleTransition('completed', 'active')).toThrow();
    expect(() => assertCycleTransition('cancelled', 'paused')).toThrow();
  });

  it('exige pesos finitos e normalizados por faixa', () => {
    expect(assertWeights(DEFAULT_PLANNING_WEIGHTS)).toBe(DEFAULT_PLANNING_WEIGHTS);
    expect(() => assertWeights({ ...DEFAULT_PLANNING_WEIGHTS, risk: -1 })).toThrow();
    expect(() => assertWeights({ ...DEFAULT_PLANNING_WEIGHTS, urgency: Number.NaN })).toThrow();
  });

  it('calcula capacidade sem inventar tempo e ignora concluídas, canceladas e bloqueadas', () => {
    const result = calculateCapacity({
      weekStart: WEEK,
      configuredMinutes: 600,
      contingencyPercent: 10,
      allocations: [{ areaId: 'area-a', percent: 80 }],
      unavailability: [{ from: '2026-11-25', to: '2026-11-26', minutesPerDay: 60 }],
      commitments: [
        commitment(),
        commitment({ id: 'task-1' }),
        commitment({ id: 'done', status: 'completed', estimateMinutes: 999 }),
        commitment({ id: 'cancelled', status: 'cancelled', estimateMinutes: 999 }),
        commitment({ id: 'blocked', blocked: true, estimateMinutes: 999 }),
        commitment({ id: 'unknown', estimateMinutes: null }),
      ],
    });
    expect(result).toMatchObject({
      weekStart: WEEK,
      weekEnd: '2026-11-29',
      contingencyMinutes: 60,
      unavailableMinutes: 120,
      availableMinutes: 420,
      committedMinutes: 120,
      remainingMinutes: 300,
      estimatedTaskCount: 1,
      unestimatedTaskCount: 1,
      blockedTaskCount: 1,
      skippedCompletedCount: 1,
      skippedCancelledCount: 1,
      coverage: 0.5,
    });
    expect(result.byArea[0]).toMatchObject({ allocatedMinutes: 336, committedMinutes: 120 });
    expect(result.warnings.join(' ')).toMatch(/sem estimativa|bloqueada/i);
  });

  it('sinaliza capacidade zerada sem gerar falsa cobertura', () => {
    const result = calculateCapacity({
      weekStart: WEEK,
      configuredMinutes: 0,
      contingencyPercent: 0,
      allocations: [],
      unavailability: [],
      commitments: [],
    });
    expect(result.availableMinutes).toBe(0);
    expect(result.overloadRatio).toBeNull();
    expect(result.coverage).toBe(0);
    expect(result.warnings.join(' ')).toMatch(/não configurada/i);
  });

  describe('capacidade: entradas de borda', () => {
    const capacity = (overrides: Partial<Parameters<typeof calculateCapacity>[0]> = {}) =>
      calculateCapacity({
        weekStart: WEEK,
        configuredMinutes: 600,
        contingencyPercent: 0,
        allocations: [],
        unavailability: [],
        commitments: [],
        ...overrides,
      });

    it.each([
      [{ weekStart: '2026-02-30' }, 'Início da semana inválido.'],
      [{ configuredMinutes: -1 }, 'Capacidade semanal inválida.'],
      [{ configuredMinutes: Number.NaN }, 'Capacidade semanal inválida.'],
      [{ contingencyPercent: 51 }, 'Reserva para imprevistos'],
      [{ contingencyPercent: -1 }, 'Reserva para imprevistos'],
      [{ commitments: [commitment({ estimateMinutes: -1 })] }, 'Estimativa negativa.'],
      [
        { unavailability: [{ from: '2026-11-26', to: '2026-11-25', minutesPerDay: 60 }] },
        'Período de indisponibilidade inválido.',
      ],
      [
        { unavailability: [{ from: '2026-11-25', to: '2026-11-26', minutesPerDay: -5 }] },
        'Minutos por dia',
      ],
    ])('recusa %o', (overrides, message) => {
      expect(() => capacity(overrides)).toThrow(message);
    });

    it('deduz só os dias de indisponibilidade dentro da semana', () => {
      const result = capacity({
        unavailability: [
          { from: '2026-11-20', to: WEEK, minutesPerDay: 30 },
          { from: '2026-11-29', to: '2026-12-05', minutesPerDay: 30 },
          { from: '2026-12-07', to: '2026-12-08', minutesPerDay: 30 },
        ],
      });
      expect(result.unavailableMinutes).toBe(60);
    });

    it('avisa, sem deduzir, quando a indisponibilidade não informa minutos', () => {
      const result = capacity({
        unavailability: [{ from: '2026-11-25', to: '2026-11-26', minutesPerDay: null }],
      });
      expect(result.unavailableMinutes).toBe(0);
      expect(result.warnings).toEqual([
        'Indisponibilidade 2026-11-25 → 2026-11-26 sem minutos por dia: não foi deduzida.',
      ]);
    });

    it('mostra a sobrecarga e o saldo de cada área', () => {
      const result = capacity({
        allocations: [{ areaId: 'area-b', percent: 50 }],
        commitments: [commitment({ estimateMinutes: 700 })],
      });
      expect(result).toMatchObject({ overloadMinutes: 100, remainingMinutes: -100 });
      expect(result.byArea.map((area) => [area.areaId, area.remainingMinutes])).toEqual([
        ['area-a', -700],
        ['area-b', 300],
      ]);
    });
  });

  it('preserva prioridade declarada e produz score determinístico explicável', () => {
    const [first] = prioritizeItems([item(), item({ id: 'goal-2', importance: 5 })]);
    if (first === undefined) throw new Error('A priorização deveria retornar ao menos um item.');
    expect(first.declaredPriority).toBe(3);
    expect(first.suggestedPriority).toBeGreaterThanOrEqual(1);
    expect(first.suggestedPriority).toBeLessThanOrEqual(5);
    expect(first.reasons.length).toBeGreaterThan(0);
    expect(prioritizeItems([item()])).toEqual(prioritizeItems([item()]));
    expect(() => prioritizeItems([item({ declaredPriority: 9 })])).toThrow();
  });

  it('descreve disputa de recursos sem recomendar abandono', () => {
    const capacity = calculateCapacity({
      weekStart: WEEK,
      configuredMinutes: 100,
      contingencyPercent: 10,
      allocations: [{ areaId: 'area-a', percent: 100 }],
      unavailability: [],
      commitments: [commitment({ estimateMinutes: 200 })],
    });
    const codes = analyzeTradeoffs({
      items: prioritizeItems([item()]),
      capacity,
      areas: [{ areaId: 'area-a', name: 'Carreira' }],
    }).map((tradeoff) => tradeoff.code);
    expect(codes).toContain('CAPACITY_OVERLOAD');
    expect(codes).toContain('AREA_COMPETITION');
  });

  it('simula sem mutar a base e ignora hipóteses inválidas com aviso', () => {
    const state = base();
    const snapshot = JSON.stringify(state);
    const result = simulateScenario(state, [
      { type: 'set_capacity', value: 300 },
      { type: 'set_goal_importance', goalId: 'inexistente', value: 5 },
      { type: 'exclude_task', taskId: 'task-1' },
    ]);
    expect(result.weeklyMinutes).toBe(300);
    expect(result.capacity.committedMinutes).toBe(0);
    expect(result.ignored).toContain('set_goal_importance sem alvo ou valor.');
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(SCENARIO_LIMITATIONS.every((item) => item.length > 0)).toBe(true);
  });

  it('compara cenários com deltas explícitos e sem previsões', () => {
    const state = base();
    const scenario = simulateScenario(state, [{ type: 'set_capacity', value: 300 }]);
    const comparison = compareScenarios(simulateScenario(state, []), scenario);
    expect(comparison.deltas.remainingMinutes).toBeLessThan(0);
    expect(comparison.deltas.topPriorityIds).toHaveLength(1);
    expect(comparison.limitations).toEqual(SCENARIO_LIMITATIONS);
  });

  it('congela snapshot de revisão com reflexões separadas', () => {
    const snapshot = buildQuarterlyReviewSnapshot({
      cycle: { name: 'Ciclo 1', startDate: WEEK, endDate: '2026-12-20', theme: null },
      items: prioritizeItems([item()]),
      capacity: calculateCapacity({
        weekStart: WEEK,
        configuredMinutes: 600,
        contingencyPercent: 10,
        allocations: [],
        unavailability: [],
        commitments: [],
      }),
      tradeoffs: [],
      completedGoalIds: ['goal-1'],
      pendingGoalIds: [],
      changedGoalIds: [],
      intelligence: { alerts: 1, recommendations: 0, sourcesWithData: ['tasks'], truncated: false },
      reflections: { learned: 'Reflexão opcional' },
      generatedAt: '2026-12-20T12:00:00.000Z',
    });
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.completedGoalIds).toEqual(['goal-1']);
    expect(snapshot.reflections).toEqual({ learned: 'Reflexão opcional' });
    expect(snapshot.generatedAt).toBe('2026-12-20T12:00:00.000Z');
    expect(JSON.stringify(snapshot)).not.toContain('previsão');
  });
});
