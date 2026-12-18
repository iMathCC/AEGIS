import { describe, expect, it } from 'vitest';
import {
  PERFORMANCE_ALGORITHMS,
  PERFORMANCE_PATTERN_MIN_POINTS,
  analyzeCrossDomain,
  buildDomainEvolution,
  buildExecutionLongitudinal,
  buildGoalProjectEvolution,
  buildPerformancePeriods,
  buildPerformanceProjection,
  buildPerformanceSnapshot,
  detectRecurringPatterns,
  expectedPeriodEnd,
  expectedPreviousPeriodEnd,
  toPerformanceAssociations,
  type DecisionReview,
  type PerformanceSeriesPoint,
} from '../src/index.js';

const PERIOD = { from: '2026-11-01', to: '2026-11-30' } as const;
const PREVIOUS = { from: '2026-10-01', to: '2026-10-31' } as const;

function series(
  values: readonly (number | null)[],
  start = '2026-11-01',
): PerformanceSeriesPoint[] {
  return values.map((value, index) => ({
    date: new Date(Date.parse(`${start}T00:00:00.000Z`) + index * 86_400_000)
      .toISOString()
      .slice(0, 10),
    value,
  }));
}

function review(): DecisionReview {
  return {
    kind: 'monthly',
    period: { ...PERIOD },
    previous: { ...PREVIOUS },
    sections: [
      {
        title: 'Fatos',
        items: [
          { label: 'Estudo', value: '120 min', kind: 'observed', sources: ['study_sessions'] },
        ],
      },
    ],
    comparisons: [],
    persistedSnapshot: false,
    limitations: ['Revisão consolidada sob demanda.'],
    explanation: {
      identified: 'Revisão mensal',
      dataUsed: ['study_sessions'],
      calculation: 'Consolidação determinística.',
      missing: [],
      period: { ...PERIOD },
      algorithmVersion: 'performance-test-review-v1',
      confidence: 0.8,
      cannotConclude: 'Não aprova decisões.',
      limitations: ['Revisão consolidada sob demanda.'],
      sources: ['study_sessions'],
    },
    algorithmVersion: 'performance-test-review-v1',
  };
}

describe('períodos longitudinais', () => {
  it('calcula o fim natural de semana, mês e trimestre sem fuso do servidor', () => {
    expect(expectedPeriodEnd('2026-11-23', 'week')).toBe('2026-11-29');
    expect(expectedPeriodEnd('2026-11-23', 'month')).toBe('2026-11-30');
    expect(expectedPeriodEnd('2026-11-23', 'quarter')).toBe('2026-12-31');
    expect(expectedPreviousPeriodEnd('2026-11-23', 'month')).toBe('2026-10-31');
    expect(expectedPreviousPeriodEnd('2026-01-15', 'quarter')).toBe('2025-12-31');
  });

  it('marca janelas incompletas e não as declara comparáveis como completas', () => {
    const periods = buildPerformancePeriods({
      today: '2026-11-23',
      comparison: 'month',
      currentExpectedEnd: '2026-11-30',
      previousExpectedEnd: '2026-10-31',
    });
    expect(periods.currentCompleteness).toBe('incomplete');
    expect(periods.previousCompleteness).toBe('incomplete');
    // Ambas as janelas são parciais na mesma proporção: comparação justa, mas não definitiva.
    expect(periods.comparable).toBe(true);
    expect(periods.limitations.join(' ')).toContain('incompleto');
  });

  it('rejeita janela observada além do fim natural', () => {
    expect(() =>
      buildPerformancePeriods({
        today: '2026-11-30',
        comparison: 'month',
        currentExpectedEnd: '2026-11-29',
      }),
    ).toThrow();
  });
});

describe('evolução por domínio', () => {
  it('soma valores reais, preserva lacunas e reutiliza os motores de tendência e suficiência', () => {
    const current = series([10, null, 20, 30, 40, 50, 60]);
    const previous = series([5, 5, 5, 5, 5, 5, 5], '2026-10-01');
    const indicator = buildDomainEvolution({
      id: 'study-minutes',
      label: 'Minutos de estudo',
      domain: 'studies',
      unit: 'minutos',
      source: 'study_sessions',
      period: { from: '2026-11-01', to: '2026-11-07' },
      current,
      previous,
      history: current,
      expectedDays: 7,
      observedDays: 6,
      requiredObservations: 3,
    });
    expect(indicator.currentValue).toBe(210);
    expect(indicator.previousValue).toBe(35);
    expect(indicator.direction).toBe('up');
    expect(indicator.points.find((point) => point.date === '2026-11-02')?.value).toBeNull();
    expect(indicator.coverage).toBeCloseTo(0.857, 3);
    expect(indicator.algorithmVersion).toBe(PERFORMANCE_ALGORITHMS.evolution);
    expect(indicator.evidence.method).toContain('observações reais');
  });

  it('marca como indisponível quando não há amostra mínima, sem inventar zero', () => {
    const indicator = buildDomainEvolution({
      id: 'health-observations',
      label: 'Observações de saúde',
      domain: 'health',
      unit: 'observações',
      source: 'health_observations',
      period: { from: '2026-11-01', to: '2026-11-07' },
      current: series([null, null, null, null, null, null, null]),
      previous: series([1, 1, 1], '2026-10-01'),
      history: series([null, null, null, null, null, null, null]),
      expectedDays: 7,
      observedDays: 0,
      requiredObservations: 3,
      missing: ['observações de saúde'],
    });
    expect(indicator.status).toBe('unavailable');
    expect(indicator.limitations.join(' ')).toContain('Ausentes');
    expect(indicator.direction).toBe('unknown');
  });
});

describe('padrões e associações', () => {
  it('só identifica padrão com amostra mínima e repetição', () => {
    const enough = detectRecurringPatterns({
      id: 'reading-trend',
      label: 'Leitura',
      domain: 'reading',
      source: 'reading_sessions',
      window: PERIOD,
      points: series([10, 9, 8, 7, 6, 5]),
    });
    expect(enough.classification).toBe('pattern');
    expect(enough.shape).toBe('decline');
    expect(enough.causality).toBe('not_claimed');

    const short = detectRecurringPatterns({
      id: 'reading-short',
      label: 'Leitura',
      domain: 'reading',
      source: 'reading_sessions',
      window: PERIOD,
      points: series([10, 9]),
    });
    expect(short.classification).toBe('inconclusive');
    expect(short.confidence).toBeNull();
    expect(PERFORMANCE_PATTERN_MIN_POINTS).toBe(6);
  });

  it('converte associações já calculadas sem reexecutar o motor', () => {
    const computed = analyzeCrossDomain({ period: PERIOD, candidates: [] });
    const converted = toPerformanceAssociations(computed);
    expect(converted).toHaveLength(computed.length);
    expect(converted.every((item) => item.causality === 'not_claimed')).toBe(true);
  });
});

describe('projeções, execução e objetivos', () => {
  it('classifica projeção como simulação e mantém premissas explícitas', () => {
    const projection = buildPerformanceProjection({
      id: 'study-projection',
      label: 'Estudo projetado',
      domain: 'studies',
      source: 'study_sessions',
      unit: 'minutos',
      nowMs: Date.parse('2026-11-30T12:00:00.000Z'),
      horizonDays: 30,
      points: [
        { date: '2026-11-01', value: 10 },
        { date: '2026-11-08', value: 20 },
        { date: '2026-11-15', value: 30 },
        { date: '2026-11-22', value: 40 },
      ],
      assumptions: ['Tendência linear dos últimos pontos.'],
    });
    expect(projection.classification).toBe('simulation');
    expect(projection.assumptions).toEqual(['Tendência linear dos últimos pontos.']);
    expect(projection.limitations.join(' ')).toContain('não previsão');
  });

  it('separa estimativa, tempo medido e capacidade declarada', () => {
    const execution = buildExecutionLongitudinal({
      period: PERIOD,
      plannedTasks: 4,
      completedTasks: 3,
      overdueTasks: 1,
      blockedTasks: 1,
      estimateMinutes: [30, null, 20, 40],
      measuredMinutes: null,
      declaredCapacityMinutes: 120,
      observedDays: 10,
      activeDays: 7,
      totalDays: 30,
      source: 'tasks',
    });
    expect(execution.completionRate).toBe(0.75);
    expect(execution.estimatedMinutes).toBe(90);
    expect(execution.unestimatedCount).toBe(1);
    expect(execution.measuredMinutes).toBeNull();
    expect(execution.capacityGapMinutes).toBe(30);
    expect(execution.limitations.join(' ')).toContain('estimativas não são medições');

    const empty = buildExecutionLongitudinal({
      period: PERIOD,
      plannedTasks: 0,
      completedTasks: 0,
      overdueTasks: 0,
      blockedTasks: 0,
      estimateMinutes: [],
      measuredMinutes: null,
      declaredCapacityMinutes: null,
      observedDays: 0,
      activeDays: 0,
      totalDays: 30,
      source: 'tasks',
    });
    expect(empty.completionRate).toBeNull();
    expect(empty.limitations.join(' ')).toContain('indefinida');
  });

  it('conta apenas atualizações registradas em objetivos e projetos', () => {
    const evolution = buildGoalProjectEvolution({
      period: PERIOD,
      entities: [
        {
          id: 'goal-1',
          kind: 'goal',
          title: 'Meta',
          status: 'active',
          updatedAt: '2026-11-12T10:00:00.000Z',
          completedAt: null,
          targetDate: '2026-12-31',
        },
        {
          id: 'project-1',
          kind: 'project',
          title: 'Projeto',
          status: 'active',
          updatedAt: '2026-10-12T10:00:00.000Z',
          completedAt: null,
          targetDate: null,
        },
      ],
      activeCycles: [
        {
          id: 'cycle-1',
          name: 'Ciclo',
          status: 'active',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
        },
      ],
    });
    expect(evolution.advanced).toBe(1);
    expect(evolution.stagnant).toBe(1);
    expect(evolution.activeCycles).toBe(1);
    expect(evolution.linkedEntities).toBe(1);
  });
});

describe('snapshot longitudinal', () => {
  it('gera ID estável, classifica itens e sinaliza ausência de persistência', () => {
    const indicator = buildDomainEvolution({
      id: 'study-minutes',
      label: 'Minutos de estudo',
      domain: 'studies',
      unit: 'minutos',
      source: 'study_sessions',
      period: { from: '2026-11-01', to: '2026-11-07' },
      current: series([10, 20, 30, 40, 50, 60, 70]),
      previous: series([5, 5, 5, 5, 5, 5, 5], '2026-10-01'),
      history: series([10, 20, 30, 40, 50, 60, 70]),
      expectedDays: 7,
      observedDays: 7,
      requiredObservations: 3,
    });
    const input = {
      kind: 'monthly' as const,
      createdAt: '2026-11-30T12:00:00.000Z',
      periods: {
        ...buildPerformancePeriods({ today: '2026-11-30', comparison: 'month' as const }),
        current: { ...PERIOD },
        previous: { ...PREVIOUS },
      },
      review: review(),
      indicators: [indicator],
      patterns: [],
      associations: [],
      projections: [],
      execution: [],
      goals: null,
      persistedSnapshot: false,
    };
    const first = buildPerformanceSnapshot(input);
    const second = buildPerformanceSnapshot(input);
    expect(first.id).toBe(second.id);
    expect(first.immutable).toBe(true);
    expect(first.sections.some((section) => section.title === 'Resultados')).toBe(true);
    expect(first.limitations.join(' ')).toContain('consolidação sob demanda');
    expect(first.algorithmVersion).toBe(PERFORMANCE_ALGORITHMS.snapshot);
  });
});
