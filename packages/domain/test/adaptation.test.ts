import { describe, expect, it } from 'vitest';
import {
  ADAPTATION_ALGORITHMS,
  buildAdaptationDashboard,
  buildAdaptationProposals,
  buildPerformancePeriods,
  compareAdaptationOutcome,
  detectAdaptationDeviations,
  simulateAdaptationAlternatives,
  type AdaptationInput,
} from '../src/index.js';

const PERIODS = buildPerformancePeriods({ today: '2026-11-25', comparison: 'month' });

function baseInput(overrides: Partial<AdaptationInput> = {}): AdaptationInput {
  return {
    today: '2026-11-25',
    comparison: 'month',
    periods: PERIODS,
    alerts: [],
    recommendations: [],
    nextAction: null,
    review: null,
    sufficiency: {
      execution: {
        status: 'sufficient',
        observations: 20,
        observedDays: 20,
        expectedDays: 30,
        requiredObservations: 3,
        coverage: 0.67,
        confidence: 0.8,
        sources: ['tasks'],
        missing: [],
        limitations: [],
        algorithmVersion: 'sufficiency-v1',
      },
    },
    comparisons: [],
    facts: {
      goalsActive: 2,
      goalsCompleted: 1,
      projectsActive: 1,
      tasksOpen: 5,
      tasksOverdue: 0,
      tasksBlocked: 0,
      tasksCompleted: 4,
      capacityWeeklyMinutes: 600,
      activeCycleId: null,
      activeCycleName: null,
    },
    ...overrides,
  };
}

describe('adaptação pessoal', () => {
  it('detecta desvio de execução com evidência e limitações', () => {
    const deviations = detectAdaptationDeviations(
      baseInput({
        facts: {
          ...baseInput().facts,
          tasksOverdue: 3,
          tasksBlocked: 2,
          tasksOpen: 12,
        },
      }),
    );
    const exec = deviations.find((d) => d.kind === 'execution_pressure');
    expect(exec).toBeDefined();
    expect(exec?.severity).toBe('attention');
    expect(exec?.evidence.length).toBeGreaterThan(0);
    expect(exec?.algorithmVersion).toBe(ADAPTATION_ALGORITHMS.deviation);
    expect(exec?.limitations.join(' ')).toContain('não indicam causa raiz');
  });

  it('não inventa desvio afirmativo quando comparação está insuficiente', () => {
    const deviations = detectAdaptationDeviations(
      baseInput({
        comparisons: [
          {
            metric: 'tasksCompleted',
            current: null,
            previous: null,
            delta: null,
            changePercent: null,
            status: 'insufficient_data',
            coverage: null,
            limitations: ['Sem dados suficientes.'],
          },
        ],
      }),
    );
    expect(deviations.some((d) => d.kind === 'metric_decline')).toBe(false);
  });

  it('gera propostas determinísticas com alternativas e simulações', () => {
    const input = baseInput({
      facts: {
        ...baseInput().facts,
        tasksOverdue: 4,
        tasksBlocked: 1,
        tasksOpen: 10,
      },
    });
    const a = buildAdaptationProposals(input);
    const b = buildAdaptationProposals(input);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a[0]?.alternatives.length).toBeGreaterThan(0);
    expect(a[0]?.simulations.length).toBeGreaterThan(0);
    expect(a[0]?.algorithmVersion).toBe(ADAPTATION_ALGORITHMS.proposal);
    expect(a[0]?.limitations.length).toBeGreaterThan(0);
  });

  it('cria proposta de monitoramento quando não há desvio relevante', () => {
    const proposals = buildAdaptationProposals(baseInput());
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.kind).toBe('monitoring');
    expect(proposals[0]?.recommendedAction).toBe('Manter curso e monitorar');
    expect(proposals[0]?.cannotConclude.length).toBeGreaterThan(0);
  });

  it('simulações são explícitas e não prometem previsão', () => {
    const input = baseInput({
      facts: { ...baseInput().facts, tasksOverdue: 2, tasksOpen: 8 },
    });
    const proposals = buildAdaptationProposals(input);
    const sim = proposals[0]?.simulations[0];
    expect(sim).toBeDefined();
    expect(sim?.assumptions.join(' ')).toContain('não é previsão');
    expect(sim?.limitations.join(' ')).toContain('não é compromisso');
  });

  it('resultado insuficiente não afirma melhora ou piora sem baseline', () => {
    const outcome = compareAdaptationOutcome({
      proposalId: 'p1',
      decisionAction: 'accept',
      decidedAt: '2026-11-25T10:00:00.000Z',
      baselinePeriod: { from: '2026-10-01', to: '2026-10-31' },
      followUpPeriod: { from: '2026-11-01', to: '2026-11-30' },
      baselineMetric: null,
      followUpMetric: 3,
      metricLabel: 'Tarefas atrasadas',
      source: 'execution.facts',
      higherIsBetter: false,
    });
    expect(outcome.status).toBe('insufficient_data');
    expect(outcome.observedChange).toContain('dados insuficientes');
    expect(outcome.limitations.join(' ')).toContain('não prova causalidade');
  });

  it('dashboard inclui algoritmos e limitações', () => {
    const dashboard = buildAdaptationDashboard(baseInput());
    expect(dashboard.algorithms.deviation).toBe(ADAPTATION_ALGORITHMS.deviation);
    expect(dashboard.limitations.join(' ')).toContain('Nenhuma ação é executada automaticamente');
  });

  it('simula alternativas com base nas alternativas fornecidas', () => {
    const proposals = buildAdaptationProposals(
      baseInput({
        facts: { ...baseInput().facts, tasksOverdue: 2, tasksBlocked: 1, tasksOpen: 9 },
      }),
    );
    const sims = simulateAdaptationAlternatives(baseInput(), proposals[0]?.alternatives ?? []);
    expect(sims.length).toBe(proposals[0]?.alternatives.length);
  });
});
