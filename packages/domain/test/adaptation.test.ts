import { describe, expect, it } from 'vitest';
import {
  ADAPTATION_ALGORITHMS,
  adaptationOutcomeMetric,
  assessAdaptationImpacts,
  buildAdaptationConstraints,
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

type Comparison = AdaptationInput['comparisons'][number];

const facts = (over: Partial<AdaptationInput['facts']>) => ({ ...baseInput().facts, ...over });
const comparison = (changePercent: number, over: Partial<Comparison> = {}): Comparison => ({
  metric: 'Minutos de estudo',
  current: 80,
  previous: 100,
  delta: -20,
  changePercent,
  status: 'ok',
  coverage: 0.9,
  limitations: ['Só dias registrados.'],
  ...over,
});
const alert = (over: object = {}) =>
  ({
    id: 'a1',
    type: 'goal_stalled',
    severity: 'critical',
    area: 'goals',
    title: 'Meta parada',
    reason: 'Sem avanço há 40 dias.',
    state: 'open',
    ruleVersion: 'v1',
    sources: ['goals'],
    evidence: [{ label: 'Dias', value: '40' }],
    explanation: { confidence: 0.3, limitations: ['Só o app.'], missing: ['progresso'] },
    ...over,
  }) as unknown as AdaptationInput['alerts'][number];
const sufficiency = (status: 'insufficient' | 'partial') => ({
  execution: { ...baseInput().sufficiency['execution'], status } as never,
});

describe('desvios', () => {
  it('alerta aberto vira desvio com a evidência e as ausências; dispensado, não', () => {
    const [deviation, ...rest] = detectAdaptationDeviations(
      baseInput({ alerts: [alert(), alert({ id: 'a2', state: 'dismissed', type: 'outro' })] }),
    );
    expect(rest).toEqual([]);
    expect(deviation).toMatchObject({
      kind: 'goal_stalled',
      severity: 'critical',
      observed: 'Dias: 40',
      confidence: 'low',
      limitations: ['Só o app.', 'Ausência: progresso'],
    });
  });

  it('alertas do mesmo tipo e área contam uma vez; sem evidência usa o motivo', () => {
    const bare = alert({ evidence: [], sources: [] });
    const deviations = detectAdaptationDeviations(baseInput({ alerts: [bare, bare] }));
    expect(deviations).toHaveLength(1);
    expect(deviations[0]?.observed).toBe('Sem avanço há 40 dias.');
    expect(deviations[0]?.evidence[0]?.source).toBe('decision.alerts');
  });

  it.each([
    [-14.9, null, null],
    [-15, 'metric_decline', 'attention'],
    [-30, 'metric_decline', 'risk'],
    [14.9, null, null],
    [15, 'metric_improvement', 'info'],
  ])('variação de %d%% → %s (%s)', (change, kind, severity) => {
    const [deviation] = detectAdaptationDeviations(
      baseInput({ comparisons: [comparison(change)] }),
    );
    expect(deviation?.kind ?? null).toBe(kind);
    expect(deviation?.severity ?? null).toBe(severity);
  });

  it('sem percentual não há desvio; sem cobertura a confiança é média', () => {
    const none = comparison(0, { changePercent: null });
    expect(detectAdaptationDeviations(baseInput({ comparisons: [none] }))).toEqual([]);
    const [deviation] = detectAdaptationDeviations(
      baseInput({ comparisons: [comparison(-20, { coverage: null })] }),
    );
    expect(deviation).toMatchObject({ confidence: 'medium', confidenceScore: 0.5 });
  });

  it('cinco atrasos já são risco, e o mais grave vem primeiro', () => {
    const deviations = detectAdaptationDeviations(
      baseInput({ comparisons: [comparison(20)], facts: facts({ tasksOverdue: 5 }) }),
    );
    expect(deviations.map((item) => [item.kind, item.severity])).toEqual([
      ['execution_pressure', 'risk'],
      ['metric_improvement', 'info'],
    ]);
  });

  it.each([
    [119, 10, true],
    [120, 10, false],
    [119, 9, false],
  ])('capacidade de %d min com %d tarefas: desalinhada = %s', (minutes, open, expected) => {
    const kinds = detectAdaptationDeviations(
      baseInput({ facts: facts({ capacityWeeklyMinutes: minutes, tasksOpen: open }) }),
    ).map((item) => item.kind);
    expect(kinds.includes('capacity_mismatch')).toBe(expected);
  });

  it('data inválida é recusada', () => {
    expect(() => detectAdaptationDeviations(baseInput({ today: '2026-02-30' }))).toThrow('today');
  });
});

describe('impactos e restrições', () => {
  it('cada tipo de desvio explica o próprio impacto', () => {
    const input = baseInput({
      alerts: [alert({ severity: 'info' })],
      facts: facts({ tasksOverdue: 6, tasksOpen: 12, capacityWeeklyMinutes: 60 }),
    });
    const deviations = detectAdaptationDeviations(input);
    const byKind = new Map(
      assessAdaptationImpacts(input, deviations).map((impact) => [
        deviations.find((item) => item.id === impact.deviationId)?.kind,
        impact,
      ]),
    );
    expect(byKind.get('execution_pressure')).toMatchObject({
      affectedTasks: ['tarefas-abertas'],
      riskImpact: expect.stringContaining('elevado'),
      capacityImpact: expect.stringContaining('sobrecarga na capacidade'),
    });
    expect(byKind.get('capacity_mismatch')).toMatchObject({
      timeImpact: 'Carga aberta pode exceder a capacidade declarada.',
      riskImpact: expect.stringContaining('moderado'),
    });
    expect(byKind.get('goal_stalled')).toMatchObject({
      affectedGoals: ['metas-ativas'],
      capacityImpact: 'Sem sinal direto de sobrecarga de capacidade.',
      riskImpact: 'Risco baixo ou informativo.',
    });
    const unknown = { ...input, facts: facts({ capacityWeeklyMinutes: null }) };
    expect(assessAdaptationImpacts(unknown, deviations)[0]?.capacityImpact).toContain(
      'não mensurável',
    );
  });

  it('só tarefa bloqueada impede; capacidade, atraso e falta de dado apenas avisam', () => {
    const summary = (input: AdaptationInput) =>
      buildAdaptationConstraints(input).map((item) => [item.kind, item.blocking]);
    expect(summary(baseInput())).toEqual([]);
    expect(
      summary(
        baseInput({
          facts: facts({ capacityWeeklyMinutes: 30, tasksBlocked: 1, tasksOverdue: 1 }),
          sufficiency: sufficiency('insufficient'),
        }),
      ),
    ).toEqual([
      ['capacity', false],
      ['dependency', true],
      ['deadline', false],
      ['data', false],
    ]);
    expect(summary(baseInput({ facts: facts({ capacityWeeklyMinutes: null }) }))).toEqual([
      ['data', false],
    ]);
  });
});

describe('propostas', () => {
  it('uma proposta por grupo, com a ação que combina com ele', () => {
    const proposals = buildAdaptationProposals(
      baseInput({
        alerts: [alert({ severity: 'info' })],
        comparisons: [comparison(-20)],
        facts: facts({ tasksOverdue: 6, tasksOpen: 12, capacityWeeklyMinutes: 100 }),
        sufficiency: sufficiency('partial'),
      }),
    );
    expect(Object.fromEntries(proposals.map((p) => [p.kind, p.recommendedAction]))).toEqual({
      execution: 'Focar no crítico',
      performance: 'Investigar queda com dados',
      planning: 'Reduzir escopo ativo',
      goals: 'Coletar dados mínimos',
    });
    expect(proposals[0]).toMatchObject({ kind: 'execution', severity: 'risk' });
    for (const proposal of proposals)
      expect(proposal.simulations.map((item) => item.alternativeId)).toEqual(
        proposal.alternatives.map((item) => item.id),
      );
  });

  it('melhora sem alternativa própria mantém o curso', () => {
    const [proposal] = buildAdaptationProposals(baseInput({ comparisons: [comparison(20)] }));
    expect(proposal).toMatchObject({
      kind: 'performance',
      recommendedAction: 'Manter curso e monitorar',
    });
  });

  it('sem capacidade e sem dados, diz o que não dá para concluir', () => {
    const [proposal] = buildAdaptationProposals(
      baseInput({
        facts: facts({ capacityWeeklyMinutes: null }),
        sufficiency: sufficiency('insufficient'),
      }),
    );
    expect(proposal?.kind).toBe('monitoring');
    expect(proposal?.cannotConclude).toHaveLength(3);
    expect(proposal?.alternatives.map((item) => item.label)).toEqual(['Coletar dados mínimos']);
  });

  it('simulação de capacidade mostra o valor declarado ou a ausência dele', () => {
    const input = baseInput({ facts: facts({ tasksOpen: 12, capacityWeeklyMinutes: 100 }) });
    const alternatives = buildAdaptationProposals(input).flatMap((item) => item.alternatives);
    const baseline = (from: AdaptationInput) =>
      simulateAdaptationAlternatives(from, alternatives).find((item) =>
        item.label.endsWith('Recalibrar capacidade'),
      )?.baseline;
    expect(baseline(input)).toBe('100 min/semana declarados.');
    expect(baseline(baseInput({ facts: facts({ capacityWeeklyMinutes: null }) }))).toBe(
      'Capacidade não declarada.',
    );
  });
});

describe('resultado depois da decisão', () => {
  const outcome = (before: number, after: number, higherIsBetter: boolean) =>
    compareAdaptationOutcome({
      proposalId: 'p1',
      decisionAction: 'accept',
      decidedAt: '2026-11-25T10:00:00.000Z',
      baselinePeriod: { from: '2026-10-01', to: '2026-10-31' },
      followUpPeriod: { from: '2026-11-01', to: '2026-11-30' },
      baselineMetric: before,
      followUpMetric: after,
      metricLabel: 'Métrica',
      source: 's',
      higherIsBetter,
    });

  it.each([
    [5, 3, false, 'improved', 'diminuiu'],
    [3, 5, false, 'worsened', 'aumentou'],
    [3, 5, true, 'improved', 'aumentou'],
    [5, 3, true, 'worsened', 'diminuiu'],
    [3, 3, true, 'unchanged', 'permaneceu igual'],
  ])('%d → %d (maior é melhor: %s) = %s', (before, after, higher, status, text) => {
    expect(outcome(before, after, higher)).toMatchObject({
      status,
      observedChange: expect.stringContaining(text),
    });
  });

  it('linha de base vem do número guardado na decisão; texto antigo não vira número', () => {
    const stored = (value: string) => ({ evidence: [{ label: 'Tarefas atrasadas', value }] });
    const metric = (kind: string, proposal: ReturnType<typeof stored> | { evidence: [] }) =>
      adaptationOutcomeMetric(kind, proposal, { tasksOverdue: 2 });
    expect(metric('execution', stored('7'))).toMatchObject({
      baselineMetric: 7,
      followUpMetric: 2,
      higherIsBetter: false,
    });
    expect(metric('execution', stored('7 atrasadas')).baselineMetric).toBeNull();
    expect(metric('execution', { evidence: [] }).baselineMetric).toBeNull();
    expect(metric('performance', stored('7')).followUpMetric).toBeNull();
  });
});
