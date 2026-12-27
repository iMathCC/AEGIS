import { describe, expect, it } from 'vitest';
import {
  PERFORMANCE_ALGORITHMS,
  PERFORMANCE_MAX_SERIES_POINTS,
  buildDomainEvolution,
  buildExecutionLongitudinal,
  buildGoalProjectEvolution,
  buildPerformancePeriods,
  buildPerformanceProjection,
  buildPerformanceSnapshot,
  detectRecurringPatterns,
  expectedPeriodEnd,
  expectedPreviousPeriodEnd,
  type PerformanceSeriesPoint,
  type PerformanceSnapshotInput,
  type PerformanceTrackedEntity,
} from '../src/performance';

const series = (start: string, values: (number | null)[]): PerformanceSeriesPoint[] =>
  values.map((value, index) => {
    const date = new Date(`${start}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + index);
    return { date: date.toISOString().slice(0, 10), value };
  });

describe('fim natural das janelas (datas locais, sem fuso do servidor)', () => {
  it('semana termina no domingo', () => {
    expect(expectedPeriodEnd('2026-12-22', 'week')).toBe('2026-12-27'); // terça
    expect(expectedPeriodEnd('2026-12-27', 'week')).toBe('2026-12-27'); // domingo
    expect(expectedPeriodEnd('2026-12-21', 'week')).toBe('2026-12-27'); // segunda
  });

  it('mês e trimestre respeitam o último dia, inclusive ano bissexto', () => {
    expect(expectedPeriodEnd('2026-12-05', 'month')).toBe('2026-12-31');
    expect(expectedPeriodEnd('2028-02-10', 'month')).toBe('2028-02-29');
    expect(expectedPeriodEnd('2027-02-10', 'month')).toBe('2027-02-28');
    expect(expectedPeriodEnd('2026-05-10', 'quarter')).toBe('2026-06-30');
    expect(expectedPeriodEnd('2026-11-30', 'quarter')).toBe('2026-12-31');
  });

  it('rejeita data inválida', () => {
    expect(() => expectedPeriodEnd('2026-02-30', 'week')).toThrow(/inválida/);
    expect(() => expectedPeriodEnd('ontem', 'month')).toThrow();
  });

  it('janela anterior termina antes da atual', () => {
    for (const mode of ['week', 'month', 'quarter'] as const) {
      const previous = expectedPreviousPeriodEnd('2026-12-22', mode);
      expect(previous < expectedPeriodEnd('2026-12-22', mode)).toBe(true);
    }
  });
});

describe('buildPerformancePeriods', () => {
  it('marca período corrente incompleto como limitação e não comparável quando difere', () => {
    const result = buildPerformancePeriods({
      today: '2026-12-22',
      comparison: 'week',
      currentExpectedEnd: '2026-12-27',
      previousExpectedEnd: expectedPreviousPeriodEnd('2026-12-22', 'week'),
    });
    expect(result.algorithmVersion).toBe(PERFORMANCE_ALGORITHMS.period);
    expect(result.currentCompleteness).toBe('incomplete');
    expect(result.limitations.some((text) => /incompleto/.test(text))).toBe(true);
  });

  it('sem fim esperado a completude é desconhecida e avisa', () => {
    const result = buildPerformancePeriods({ today: '2026-12-22', comparison: 'week' });
    expect(result.currentCompleteness).toBe('unknown');
    expect(result.limitations.join(' ')).toMatch(/fim natural/);
  });

  it('rejeita período observado além do fim esperado', () => {
    expect(() =>
      buildPerformancePeriods({
        today: '2026-12-22',
        comparison: 'week',
        currentExpectedEnd: '2026-12-20',
      }),
    ).toThrow(/ultrapassa/);
  });
});

const evolutionBase = {
  id: 'study-minutes',
  label: 'Estudo',
  domain: 'studies' as const,
  unit: 'min',
  source: 'study_sessions',
  period: { from: '2026-12-15', to: '2026-12-21' },
  expectedDays: 7,
  requiredObservations: 3,
};

describe('buildDomainEvolution', () => {
  it('valida entradas inválidas (fail closed)', () => {
    const ok = {
      ...evolutionBase,
      current: series('2026-12-15', [10, 20, 30]),
      previous: series('2026-12-08', [5, 5, 5]),
      history: series('2026-11-20', [1, 2, 3, 4, 5, 6]),
      observedDays: 3,
    };
    expect(() => buildDomainEvolution({ ...ok, observedDays: 8 })).toThrow(/observados/);
    expect(() => buildDomainEvolution({ ...ok, expectedDays: -1 })).toThrow(/esperados/);
    expect(() => buildDomainEvolution({ ...ok, requiredObservations: 0 })).toThrow(/mínimas/);
    expect(() =>
      buildDomainEvolution({ ...ok, current: [{ date: '2026-13-40', value: 1 }] }),
    ).toThrow(/data local/);
    expect(() =>
      buildDomainEvolution({ ...ok, current: [{ date: '2026-12-15', value: Infinity }] }),
    ).toThrow(/não finito/);
    expect(() =>
      buildDomainEvolution({ ...ok, current: [{ date: '2026-12-15', value: 1, sampleCount: -1 }] }),
    ).toThrow(/amostra/);
    expect(() =>
      buildDomainEvolution({
        ...ok,
        history: series('2026-01-01', new Array(PERFORMANCE_MAX_SERIES_POINTS + 1).fill(1)),
      }),
    ).toThrow(/limite/);
    expect(() =>
      buildDomainEvolution({ ...ok, period: { from: '2026-12-21', to: '2026-12-15' } }),
    ).toThrow(/invertido/);
  });

  it('dados parciais ficam "observed" (nunca "calculated") e lacunas não viram zero', () => {
    const result = buildDomainEvolution({
      ...evolutionBase,
      current: series('2026-12-15', [null, null, 10, null]),
      previous: [],
      history: series('2026-12-01', [null, null, 10]),
      observedDays: 1,
    });
    expect(result.status).toBe('observed');
    expect(result.limitations).toContain('Séries ausentes não foram preenchidas com zero.');
    expect(result.points.every((point) => point.value === null || point.value === 10)).toBe(true);
    expect(result.algorithmVersion).toBe(PERFORMANCE_ALGORITHMS.evolution);
  });

  it('sem nenhuma observação fica indisponível', () => {
    const result = buildDomainEvolution({
      ...evolutionBase,
      current: [],
      previous: [],
      history: [],
      observedDays: 0,
    });
    expect(result.status).toBe('unavailable');
    expect(result.currentValue).toBeNull();
  });

  it('com dados completos compara períodos e preserva a proveniência', () => {
    const result = buildDomainEvolution({
      ...evolutionBase,
      current: series('2026-12-15', [30, 30, 30, 30, 30, 30, 30]),
      previous: series('2026-12-08', [10, 10, 10, 10, 10, 10, 10]),
      history: series(
        '2026-11-01',
        Array.from({ length: 50 }, (_, index) => 10 + index),
      ),
      observedDays: 7,
    });
    expect(result.status).not.toBe('unavailable');
    expect(result.currentValue).toBe(210);
    expect(result.previousValue).toBe(70);
    expect(result.delta).toBe(140);
    expect(result.evidence.source).toBe('study_sessions');
    expect(result.points.length).toBeLessThanOrEqual(PERFORMANCE_MAX_SERIES_POINTS);
    // determinismo: mesma entrada, mesma saída
    const again = buildDomainEvolution({
      ...evolutionBase,
      current: series('2026-12-15', [30, 30, 30, 30, 30, 30, 30]),
      previous: series('2026-12-08', [10, 10, 10, 10, 10, 10, 10]),
      history: series(
        '2026-11-01',
        Array.from({ length: 50 }, (_, index) => 10 + index),
      ),
      observedDays: 7,
    });
    expect(again).toEqual(result);
  });
});

const patternBase = {
  id: 'p',
  label: 'Padrão',
  domain: 'studies' as const,
  source: 'study_sessions',
  window: { from: '2026-12-01', to: '2026-12-30' },
};

describe('detectRecurringPatterns', () => {
  it('queda repetida com amostra mínima vira padrão identificado, sem causalidade', () => {
    const result = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', [90, 80, 70, 60, 50, 40, 30]),
    });
    expect(result.status).toBe('identified');
    expect(result.shape).toBe('decline');
    expect(result.causality).toBe('not_claimed');
    expect(result.limitations.join(' ')).toMatch(/causalidade/);
  });

  it('melhora repetida é identificada como improvement', () => {
    const result = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', [10, 20, 30, 40, 50, 60, 70]),
    });
    expect(result.shape).toBe('improvement');
    expect(result.recurrentSteps).toBeGreaterThanOrEqual(3);
  });

  it('série perfeitamente alternada é oscilação, nunca queda (regressão v1)', () => {
    const result = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', [10, 50, 10, 50, 10, 50, 10]),
    });
    expect(result.shape).toBe('oscillation');
    expect(result.status).not.toBe('identified');
    expect(result.algorithmVersion).toBe('performance-pattern-v2');
  });

  it('oscilação não é padrão de tendência', () => {
    const result = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', [10, 50, 10, 50, 10, 50, 10]),
    });
    expect(result.shape).not.toBe('decline');
    expect(result.status).not.toBe('identified');
  });

  it('amostra curta vira hipótese ou inconclusiva e informa a insuficiência', () => {
    const short = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', [30, 20, 10]),
    });
    expect(short.status).not.toBe('identified');
    expect(short.confidence).toBeNull();
    expect(short.limitations.join(' ')).toMatch(/insuficiente/);
    const one = detectRecurringPatterns({ ...patternBase, points: series('2026-12-01', [30]) });
    expect(one.status).toBe('inconclusive');
    expect(one.shape).toBe('unknown');
  });

  it.each([
    ['maioria de quedas', [50, 40, 45, 30, 20, 10, 5], 'decline', 'identified'],
    ['maioria de altas', [5, 10, 8, 20, 30, 40, 50], 'improvement', 'identified'],
    ['série constante', [5, 5, 5, 5, 5, 5, 5], 'stable', 'hypothesis'],
    ['altas e quedas sem maioria', [5, 5, 9, 9, 3, 3, 3], 'oscillation', 'hypothesis'],
  ])('%s', (_label, values, shape, status) => {
    const result = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', values),
    });
    expect(result).toMatchObject({ shape, status });
  });

  it('rejeita amostra mínima inválida e valores nulos não contam', () => {
    expect(() =>
      detectRecurringPatterns({ ...patternBase, points: [], minimumObservations: 0 }),
    ).toThrow(/mínima/);
    const withGaps = detectRecurringPatterns({
      ...patternBase,
      points: series('2026-12-01', [null, null, null, null, null, null, null]),
    });
    expect(withGaps.observations).toBe(0);
    expect(withGaps.status).toBe('inconclusive');
  });
});

describe('buildExecutionLongitudinal', () => {
  const base = {
    period: { from: '2026-12-15', to: '2026-12-21' },
    plannedTasks: 10,
    completedTasks: 6,
    overdueTasks: 1,
    blockedTasks: 2,
    estimateMinutes: [30, 60, null],
    measuredMinutes: null,
    declaredCapacityMinutes: 600,
    observedDays: 5,
    activeDays: 4,
    totalDays: 7,
    source: 'tasks',
  };

  it('calcula taxa, estimativa e folga sem tratar ausência como zero', () => {
    const result = buildExecutionLongitudinal(base);
    expect(result.completionRate).toBe(0.6);
    expect(result.estimatedMinutes).toBe(90);
    expect(result.unestimatedCount).toBe(1);
    expect(result.capacityGapMinutes).toBe(510);
    expect(result.measuredMinutes).toBeNull();
    expect(result.limitations.join(' ')).toMatch(/estimativas não são medições/);
  });

  it('sem tarefas planejadas a taxa é indefinida, não zero', () => {
    const result = buildExecutionLongitudinal({
      ...base,
      plannedTasks: 0,
      completedTasks: 0,
      blockedTasks: 0,
      overdueTasks: 0,
    });
    expect(result.completionRate).toBeNull();
    expect(result.limitations.join(' ')).toMatch(/indefinida/);
  });

  it('sem capacidade ou estimativas não inventa folga', () => {
    const result = buildExecutionLongitudinal({
      ...base,
      declaredCapacityMinutes: null,
      estimateMinutes: [null, null],
    });
    expect(result.capacityGapMinutes).toBeNull();
    expect(result.estimatedMinutes).toBeNull();
  });

  it('rejeita contagens inválidas e inconsistentes', () => {
    expect(() => buildExecutionLongitudinal({ ...base, plannedTasks: -1 })).toThrow(/inválidas/);
    expect(() => buildExecutionLongitudinal({ ...base, completedTasks: 1.5 })).toThrow(/inválidas/);
    expect(() =>
      buildExecutionLongitudinal({ ...base, completedTasks: 9, blockedTasks: 3 }),
    ).toThrow(/excedem/);
    expect(() => buildExecutionLongitudinal({ ...base, measuredMinutes: NaN })).toThrow(/medido/);
    expect(() =>
      buildExecutionLongitudinal({ ...base, declaredCapacityMinutes: Infinity }),
    ).toThrow(/Capacidade/);
  });
});

describe('buildPerformanceProjection', () => {
  it('é sempre simulação, declara pressupostos e não é previsão', () => {
    const result = buildPerformanceProjection({
      id: 'proj',
      label: 'Projeção',
      domain: 'studies',
      source: 'study_sessions',
      unit: 'min',
      nowMs: Date.parse('2026-12-22T12:00:00.000Z'),
      horizonDays: 14,
      points: series('2026-12-01', [10, 12, 14, 16, 18, 20, 22, 24]).map((point) => ({
        date: point.date,
        value: point.value ?? 0,
      })),
      assumptions: ['ritmo atual se mantém'],
    });
    expect(result.classification).toBe('simulation');
    expect(result.assumptions).toEqual(['ritmo atual se mantém']);
    expect(result.limitations.join(' ')).toMatch(/não previsão/);
    expect(result.algorithmVersion).toBe(PERFORMANCE_ALGORITHMS.projection);
  });

  it('dados insuficientes não produzem valor projetado', () => {
    const result = buildPerformanceProjection({
      id: 'proj',
      label: 'Projeção',
      domain: 'studies',
      source: 'study_sessions',
      unit: 'min',
      nowMs: Date.parse('2026-12-22T12:00:00.000Z'),
      horizonDays: 14,
      points: [{ date: '2026-12-01', value: 10 }],
      assumptions: [],
    });
    expect(result.status).toBe('insufficient_data');
    expect(result.projectedValue).toBeNull();
  });
});

it('janela anterior atravessa a virada do ano', () => {
  expect(expectedPreviousPeriodEnd('2026-01-15', 'month')).toBe('2025-12-31');
  expect(expectedPreviousPeriodEnd('2026-03-15', 'month')).toBe('2026-02-28');
  expect(expectedPreviousPeriodEnd('2026-02-10', 'quarter')).toBe('2025-12-31');
  expect(expectedPreviousPeriodEnd('2026-05-10', 'quarter')).toBe('2026-03-31');
  expect(expectedPreviousPeriodEnd('2026-01-01', 'week')).toBe('2025-12-28');
});

describe('evolução de objetivos e projetos', () => {
  const period = { from: '2026-12-01', to: '2026-12-31' };
  const entity = (over: Partial<PerformanceTrackedEntity>): PerformanceTrackedEntity => ({
    id: 'e',
    kind: 'goal',
    title: 'e',
    status: 'active',
    updatedAt: '2026-12-10',
    completedAt: null,
    targetDate: null,
    ...over,
  });
  const cycle = {
    id: 'c',
    name: 'c',
    status: 'active',
    startDate: '2026-10-01',
    endDate: '2026-12-31',
  };

  it('conta só o que mudou dentro do período, com as bordas incluídas', () => {
    const result = buildGoalProjectEvolution({
      period,
      entities: [
        entity({ updatedAt: '2026-12-01' }),
        entity({ updatedAt: '2026-12-31', completedAt: '2026-12-31', targetDate: '2026-12-31' }),
        entity({ updatedAt: '2026-11-30', completedAt: '2026-11-30' }),
        entity({ updatedAt: '2027-01-01', completedAt: '2027-01-01' }),
      ],
      activeCycles: [cycle, { ...cycle, status: 'planned' }],
    });
    expect(result).toMatchObject({
      advanced: 2,
      stagnant: 2,
      completed: 1,
      activeCycles: 1,
      linkedEntities: 1,
    });
    expect(result.limitations.join(' ')).not.toContain('Nenhum ciclo');
  });

  it.each([
    ['atualização', entity({ updatedAt: 'x' }), cycle],
    ['conclusão', entity({ completedAt: 'x' }), cycle],
    ['Data-alvo', entity({ targetDate: '2026-02-30' }), cycle],
    ['Ciclo', entity({}), { ...cycle, endDate: '2026-09-01' }],
  ])('recusa %s inválida', (message, item, activeCycle) => {
    expect(() =>
      buildGoalProjectEvolution({ period, entities: [item], activeCycles: [activeCycle] }),
    ).toThrow(message);
  });
});

describe('consolidação do período', () => {
  const periods = buildPerformancePeriods({ today: '2026-12-22', comparison: 'month' });
  const base = {
    kind: 'monthly',
    createdAt: '2026-12-22T10:00:00.000Z',
    periods,
    review: { limitations: ['Da revisão.'] },
    indicators: [],
    patterns: [],
    associations: [],
    projections: [],
    execution: [],
    goals: null,
    persistedSnapshot: false,
  } as unknown as PerformanceSnapshotInput;
  const build = (over: object) =>
    buildPerformanceSnapshot({ ...base, ...over } as PerformanceSnapshotInput);
  const items = (over: object, title: string) =>
    build(over)
      .sections.find((section) => section.title === title)
      ?.items.map((entry) => [entry.label, entry.value, entry.kind]);

  it('o mesmo conteúdo tem o mesmo id; conteúdo diferente, outro', () => {
    expect(build({}).id).toBe(build({ createdAt: '2026-12-23T10:00:00.000Z' }).id);
    expect(build({ kind: 'quarterly' }).id).not.toBe(build({}).id);
    expect(() => build({ createdAt: 'agora' })).toThrow('criação');
  });

  it('resultados separam subida, queda e falta de evidência', () => {
    const indicator = (
      label: string,
      status: string,
      direction: string,
      currentValue: unknown,
    ) => ({
      label,
      status,
      direction,
      currentValue,
      unit: 'min',
      source: 's',
      limitations: [],
    });
    const indicators = [
      indicator('A', 'calculated', 'down', 5),
      indicator('B', 'calculated', 'up', 9),
      indicator('C', 'unavailable', 'unknown', null),
      indicator('D', 'observed', 'up', 1),
    ];
    expect(items({ indicators }, 'Resultados')).toEqual([
      ['B', 'up · 9 min', 'calculated'],
      ['A', 'queda · 5 min', 'calculated'],
      ['C', 'sem evidência suficiente', 'insufficient'],
    ]);
  });

  it('execução sem registro é dita como ausência, nunca como zero', () => {
    const period = periods.current;
    const execution = (over: object) => ({
      period,
      source: 's',
      limitations: [],
      completionRate: null,
      measuredMinutes: null,
      consistency: { status: 'insufficient_data', coverage: 0 },
      ...over,
    });
    const values = (over: object) =>
      items({ execution: [execution(over)] }, 'Execução')?.map(([, value]) => value);
    expect(values({})).toEqual(['indefinida', 'cobertura insuficiente', 'não registrado']);
    expect(
      values({
        completionRate: 0.5,
        measuredMinutes: 0,
        consistency: { status: 'available', coverage: 0.8 },
      }),
    ).toEqual(['50%', '80% de cobertura', '0 min']);
  });

  it('associações sem amostra ficam de fora e projeção é sempre simulação', () => {
    const associations = [
      { label: 'Ok', status: 'ok', relation: 'positive', correlation: 0.7, limitations: [] },
      { label: 'Fraca', status: 'insufficient_data', relation: 'none', limitations: [] },
    ];
    const pattern = (classification: string) => ({
      label: classification,
      classification,
      observations: 6,
      source: 's',
      limitations: [],
    });
    expect(
      items(
        { associations, patterns: [pattern('pattern'), pattern('hypothesis')] },
        'Padrões e associações',
      )?.map(([label, , kind]) => [label, kind]),
    ).toEqual([
      ['pattern', 'calculated'],
      ['hypothesis', 'insufficient'],
      ['Ok', 'calculated'],
    ]);
    const projection = (status: string) => ({
      label: status,
      status,
      projectedValue: 12,
      unit: 'min',
      horizonDays: 7,
      source: 's',
      limitations: [],
    });
    expect(
      items(
        {
          projections: [projection('available'), projection('insufficient_data')],
          goals: { advanced: 3, limitations: [] },
        },
        'Próximo período',
      ),
    ).toEqual([
      ['available', 'projeção 12 min · horizonte 7d', 'simulation'],
      ['insufficient_data', 'dados insuficientes para projetar', 'simulation'],
      ['Objetivos atualizados no período', '3', 'observed'],
    ]);
  });

  it('avisa quando não há snapshot guardado', () => {
    const text = 'Nenhum snapshot persistido';
    expect(build({}).limitations.join(' ')).toContain(text);
    expect(build({ persistedSnapshot: true }).limitations.join(' ')).not.toContain(text);
  });
});
