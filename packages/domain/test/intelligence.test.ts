import { describe, expect, it } from 'vitest';
import { DomainError } from '../src/errors';
import {
  analyzeConsistency,
  analyzeTrend,
  buildAlerts,
  buildCoverageReport,
  buildProjection,
  buildRecommendations,
  buildWeeklyReview,
  INTELLIGENCE_ALGORITHMS,
  makeMetric,
  previousPeriod,
  summarizeWindow,
  TREND_MIN_POINTS,
  type AlertInput,
  type WeeklyReviewInput,
} from '../src/intelligence';

const WINDOW = { from: '2026-10-26', to: '2026-11-22' } as const;
const NOW = Date.parse('2026-11-22T12:00:00.000Z');

function points(values: readonly (number | null)[]) {
  return values.map((value, index) => ({
    date: `2026-11-${String(15 + index).padStart(2, '0')}`,
    value,
    sampleCount: value === null ? 0 : 1,
  }));
}

function alertInput(overrides: Partial<AlertInput> = {}): AlertInput {
  return {
    date: '2026-11-22',
    nowMs: NOW,
    goals: [],
    projects: [],
    tasks: [],
    currentStudy: { minutes: 0, sessions: 0, observedDays: 0 },
    previousStudy: { minutes: 0, sessions: 0, observedDays: 0 },
    sourcesWithData: ['study_sessions'],
    truncated: false,
    ...overrides,
  };
}

function reviewInput(overrides: Partial<WeeklyReviewInput> = {}): WeeklyReviewInput {
  const facts = {
    weekStart: '2026-11-16',
    weekEnd: '2026-11-22',
    studyMinutes: 120,
    studySessions: 2,
    studyObservedDays: 2,
    tasksCompleted: 1,
    tasksOverdue: 0,
    activeProjects: 1,
    movedProjects: 1,
    goalsUpdated: 1,
    milestonesCompleted: 0,
  };
  return {
    weekStart: '2026-11-16',
    timezone: 'America/Sao_Paulo',
    generatedAt: '2026-11-22T12:00:00.000Z',
    current: facts,
    previous: { ...facts, weekStart: '2026-11-09', weekEnd: '2026-11-15' },
    metrics: [],
    trends: [],
    alerts: [],
    recommendations: [],
    coverage: buildCoverageReport([], ['finance']),
    ...overrides,
  };
}

describe('motor de inteligência determinístico', () => {
  it('marca algoritmos e versões explicitamente', () => {
    expect(INTELLIGENCE_ALGORITHMS.trend).toBe('intel-trend-v1');
    expect(
      makeMetric({
        id: 'study_minutes',
        name: 'Minutos',
        area: 'studies',
        kind: 'observed',
        value: 60,
        unit: 'min',
        period: WINDOW,
        referenceDate: '2026-11-22',
        source: 'study_sessions',
        coverage: 0.5,
        confidence: null,
      }).algorithmVersion,
    ).toBe(INTELLIGENCE_ALGORITHMS.metric);
  });

  it('não chama uma única observação de tendência e não preenche lacunas com zero', () => {
    const one = analyzeTrend({
      id: 'study',
      label: 'Estudo',
      area: 'studies',
      window: WINDOW,
      points: points([10, null, null]),
    });
    expect(one).toMatchObject({
      status: 'insufficient_data',
      direction: 'unknown',
      observedPoints: 1,
      changePercent: null,
    });

    const three = analyzeTrend({
      id: 'study',
      label: 'Estudo',
      area: 'studies',
      window: WINDOW,
      points: points([10, null, 15, 20]),
    });
    expect(three).toMatchObject({
      status: 'ok',
      observedPoints: TREND_MIN_POINTS,
      direction: 'up',
      firstValue: 10,
      lastValue: 20,
      absoluteChange: 10,
      changePercent: 100,
    });
  });

  it('deixa variação percentual indefinida quando a base é zero', () => {
    const trend = analyzeTrend({
      id: 'tasks',
      label: 'Tarefas',
      area: 'tasks',
      window: WINDOW,
      points: points([0, 1, 2]),
    });
    expect(trend.status).toBe('ok');
    expect(trend.absoluteChange).toBe(2);
    expect(trend.changePercent).toBeNull();
  });

  it('classifica estabilidade com limiar explícito e rejeita configuração inválida', () => {
    const stable = analyzeTrend({
      id: 'study',
      label: 'Estudo',
      area: 'studies',
      window: WINDOW,
      points: points([100, 101, 100.5]),
      stableEpsilon: 1,
    });
    expect(stable.direction).toBe('stable');
    expect(stable.stable).toBe(true);
    expect(() =>
      analyzeTrend({
        id: 'x',
        label: 'X',
        area: 'studies',
        window: WINDOW,
        points: [],
        stableEpsilon: -1,
      }),
    ).toThrow(DomainError);
  });

  it('separa ausência de registro de ausência de atividade', () => {
    const result = analyzeConsistency({
      area: 'studies',
      period: WINDOW,
      observedDays: 1,
      activeDays: 1,
      totalDays: 28,
      source: 'study_sessions',
    });
    expect(result).toMatchObject({
      status: 'insufficient_data',
      coverage: 0.036,
      unobservedDays: 27,
      inactiveDays: 0,
      recordedFrequency: null,
    });
    expect(result.note).toContain('sem informação');

    const complete = analyzeConsistency({
      area: 'tasks',
      period: WINDOW,
      observedDays: 10,
      activeDays: 6,
      totalDays: 10,
      source: 'tasks',
    });
    expect(complete).toMatchObject({
      status: 'available',
      recordedFrequency: 0.6,
      inactiveDays: 4,
      unobservedDays: 0,
    });
    expect(() =>
      analyzeConsistency({
        area: 'tasks',
        period: WINDOW,
        observedDays: 3,
        activeDays: 4,
        totalDays: 10,
        source: 'tasks',
      }),
    ).toThrow(DomainError);
  });

  it('gera alertas apenas de fatos e recomendações apenas de alertas', () => {
    const alerts = buildAlerts(
      alertInput({
        tasks: Array.from({ length: 5 }, (_, index) => ({
          id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          title: `Vencida ${index + 1}`,
          status: 'todo',
          priority: 'high',
          projectId: null,
          dueDate: '2026-11-21',
          overdue: true,
          blocked: false,
        })),
      }),
    );
    expect(alerts.map((item) => item.code)).toContain('TASK_OVERDUE_ACCUMULATION');
    expect(alerts.map((item) => item.code)).not.toContain('INSUFFICIENT_DATA');

    const recommendations = buildRecommendations(alerts);
    expect(recommendations.length).toBeGreaterThan(0);
    expect(recommendations.length).toBeLessThanOrEqual(6);
    expect(recommendations.every((item) => item.algorithmVersion.length > 0)).toBe(true);
    expect(buildRecommendations([])).toEqual([]);
  });

  it('não trata progresso ausente como zero em alerta de prazo próximo', () => {
    const withoutProgress = buildAlerts(
      alertInput({
        goals: [
          {
            id: 'goal-1',
            title: 'Objetivo sem progresso registrado',
            status: 'active',
            priority: 3,
            targetDate: '2026-11-23',
            lastUpdatedAt: '2026-11-22T10:00:00.000Z',
            progressPercent: null,
            linkedActions: 2,
          },
        ],
      }),
    );
    expect(withoutProgress.map((item) => item.code)).not.toContain('GOAL_DUE_SOON_LOW_PROGRESS');

    const withLowProgress = buildAlerts(
      alertInput({
        goals: [
          {
            id: 'goal-1',
            title: 'Objetivo com progresso baixo',
            status: 'active',
            priority: 3,
            targetDate: '2026-11-23',
            lastUpdatedAt: '2026-11-22T10:00:00.000Z',
            progressPercent: 40,
            linkedActions: 2,
          },
        ],
      }),
    );
    expect(withLowProgress.map((item) => item.code)).toContain('GOAL_DUE_SOON_LOW_PROGRESS');
  });

  it('não alerta queda de estudo sem bases observadas suficientes', () => {
    const alerts = buildAlerts(
      alertInput({
        currentStudy: { minutes: 10, sessions: 1, observedDays: 1 },
        previousStudy: { minutes: 100, sessions: 4, observedDays: 4 },
      }),
    );
    expect(alerts.map((item) => item.code)).not.toContain('STUDY_TIME_DROP');
  });

  it('avalia cobertura sem transformar área sem fonte em zero', () => {
    const coverage = buildCoverageReport(
      [
        {
          key: 'study_sessions',
          label: 'Estudos',
          recordCount: 4,
          observedDays: 4,
          expectedDays: 28,
          firstDate: '2026-11-01',
          lastDate: '2026-11-22',
          fields: ['localDate', 'courseId'],
          populatedFields: ['localDate'],
        },
      ],
      ['finance', 'health'],
    );
    expect(coverage.sources[0]).toMatchObject({
      coverageRatio: 0.143,
      missingFields: ['courseId'],
    });
    expect(coverage.unconnectedAreas).toEqual(['finance', 'health']);
  });

  it('projeta somente com histórico suficiente e expõe R²', () => {
    const insufficient = buildProjection({
      id: 'study',
      label: 'Estudo',
      area: 'studies',
      unit: 'min',
      nowMs: NOW,
      horizonDays: 7,
      points: [
        { date: '2026-11-20', value: 10 },
        { date: '2026-11-21', value: 20 },
      ],
    });
    expect(insufficient).toMatchObject({
      status: 'insufficient_data',
      projectedValue: null,
      confidence: null,
      limitations: ['Histórico insuficiente para estimar ritmo.'],
    });

    const available = buildProjection({
      id: 'study',
      label: 'Estudo',
      area: 'studies',
      unit: 'min',
      nowMs: NOW,
      horizonDays: 7,
      points: [
        { date: '2026-11-19', value: 10 },
        { date: '2026-11-20', value: 20 },
        { date: '2026-11-21', value: 30 },
        { date: '2026-11-22', value: 40 },
      ],
    });
    expect(available).toMatchObject({
      status: 'available',
      dataPoints: 4,
      projectedValue: 110,
      confidence: 1,
    });
    expect(() =>
      buildProjection({
        id: 'x',
        label: 'X',
        area: 'studies',
        unit: 'min',
        nowMs: NOW,
        horizonDays: 0,
        points: [],
      }),
    ).toThrow(DomainError);
  });

  it('resume janelas apenas com amostras dentro do período', () => {
    expect(
      summarizeWindow(
        [
          { localDate: '2026-11-21', value: 30 },
          { localDate: '2026-11-25', value: 90 },
        ],
        { from: '2026-11-20', to: '2026-11-22' },
      ),
    ).toEqual({ minutes: 30, sessions: 1, observedDays: 1 });
    expect(previousPeriod({ from: '2026-11-16', to: '2026-11-22' })).toEqual({
      from: '2026-11-09',
      to: '2026-11-15',
    });
  });

  it('monta revisão semanal com semanas locais e limitações explícitas', () => {
    const snapshot = buildWeeklyReview(
      reviewInput({
        trends: [
          analyzeTrend({
            id: 'study',
            label: 'Estudo',
            area: 'studies',
            window: WINDOW,
            points: points([null, null, null]),
          }),
        ],
      }),
    );
    expect(snapshot).toMatchObject({
      schemaVersion: 1,
      weekStart: '2026-11-16',
      weekEnd: '2026-11-22',
      timezone: 'America/Sao_Paulo',
      periods: {
        current: { from: '2026-11-16', to: '2026-11-22' },
        previous: { from: '2026-11-09', to: '2026-11-15' },
      },
    });
    expect(snapshot.sections.happened.length).toBeGreaterThan(0);
    expect(snapshot.limitations).toContain(
      'Sem fonte de dados conectada: finance. Nenhum valor foi assumido para esta área.',
    );
    expect(
      snapshot.limitations.some((item) =>
        item.includes('São necessárias pelo menos 3 observações'),
      ),
    ).toBe(true);
    expect(snapshot.algorithmVersion).toBe(INTELLIGENCE_ALGORITHMS.weeklyReview);
    expect(() => buildWeeklyReview(reviewInput({ weekStart: '2026-11-18' }))).toThrow(DomainError);
  });
});
