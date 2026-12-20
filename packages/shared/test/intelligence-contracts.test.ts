import { describe, expect, it } from 'vitest';
import {
  createWeeklyReviewRequestSchema,
  intelligenceDashboardDtoSchema,
  intelligenceQuerySchema,
  intelligenceSeriesDtoSchema,
  intelligenceTimelineQuerySchema,
  updateWeeklyReviewRequestSchema,
  weeklyReviewListQuerySchema,
  weeklyReflectionsSchema,
} from '../src/intelligence';

const PERIOD = { from: '2026-11-16', to: '2026-11-22' };
const COVERAGE = {
  sources: [],
  unconnectedAreas: ['finance'],
  formula: 'cobertura = dias com registro / dias esperados no período; 0 quando não há registros',
  algorithmVersion: 'intel-coverage-v1',
};

function dashboard() {
  return {
    date: '2026-11-22',
    timezone: 'America/Sao_Paulo',
    generatedAt: '2026-11-22T12:00:00.000Z',
    window: PERIOD,
    metrics: [],
    series: [],
    trends: [],
    consistency: [],
    alerts: [],
    recommendations: [],
    projections: [],
    coverage: COVERAGE,
    currentState: {
      studyMinutes: 0,
      studySessions: 0,
      activeProjects: 0,
      activeGoals: 0,
      relevantTasks: 0,
    },
    sourcesWithData: [],
    truncated: false,
    algorithms: {
      metric: 'intel-metric-v1',
      trend: 'intel-trend-v1',
      consistency: 'intel-consistency-v1',
      alert: 'intel-alert-v1',
      recommendation: 'intel-recommendation-v1',
      projection: 'intel-projection-linear-v1',
      coverage: 'intel-coverage-v1',
    },
  };
}

describe('contratos de inteligência', () => {
  it('limita a janela e rejeita campos desconhecidos', () => {
    expect(intelligenceQuerySchema.safeParse({}).data).toEqual({ weeks: 4 });
    expect(intelligenceQuerySchema.safeParse({ weeks: '6' }).data).toEqual({ weeks: 6 });
    expect(intelligenceQuerySchema.safeParse({ weeks: 1 }).success).toBe(false);
    expect(intelligenceQuerySchema.safeParse({ weeks: 9 }).success).toBe(false);
    expect(intelligenceQuerySchema.safeParse({ weeks: 4, extra: true }).success).toBe(false);
  });

  it('valida filtros de linha do tempo e cursor restrito', () => {
    expect(intelligenceTimelineQuerySchema.safeParse({ area: 'reviews' }).success).toBe(true);
    expect(intelligenceTimelineQuerySchema.safeParse({ kind: 'review' }).success).toBe(true);
    expect(intelligenceTimelineQuerySchema.safeParse({ area: 'finance' }).success).toBe(false);
    expect(
      intelligenceTimelineQuerySchema.safeParse({
        cursor: 'event:00000000-0000-7000-8000-000000000001',
      }).success,
    ).toBe(true);
    expect(intelligenceTimelineQuerySchema.safeParse({ cursor: 'review:1' }).success).toBe(false);
  });

  it('aceita lacunas explícitas em séries, mas não valores não finitos', () => {
    expect(
      intelligenceSeriesDtoSchema.safeParse({
        id: 'study_minutes',
        label: 'Minutos',
        unit: 'min',
        points: [{ date: '2026-11-16', value: null, sampleCount: 0 }],
      }).success,
    ).toBe(true);
    expect(
      intelligenceSeriesDtoSchema.safeParse({
        id: 'study_minutes',
        label: 'Minutos',
        unit: 'min',
        points: [{ date: '2026-11-16', value: Number.NaN, sampleCount: 1 }],
      }).success,
    ).toBe(false);
  });

  it('aplica allowlist no envelope do painel', () => {
    expect(intelligenceDashboardDtoSchema.safeParse(dashboard()).success).toBe(true);
    expect(
      intelligenceDashboardDtoSchema.safeParse({ ...dashboard(), rawSql: 'SELECT *' }).success,
    ).toBe(false);
    expect(
      intelligenceDashboardDtoSchema.safeParse({
        ...dashboard(),
        metrics: [{ id: 'x', extra: true }],
      }).success,
    ).toBe(false);
  });

  it('exige timezone explícita e reflexões limitadas', () => {
    expect(
      createWeeklyReviewRequestSchema.safeParse({
        weekStart: '2026-11-16',
        timezone: 'America/Sao_Paulo',
        reflections: { worked: 'Funcionou' },
      }).success,
    ).toBe(true);
    // A API normaliza qualquer data da semana para a segunda-feira local.
    expect(
      createWeeklyReviewRequestSchema.safeParse({ weekStart: '2026-11-18', timezone: 'UTC' })
        .success,
    ).toBe(true);
    expect(createWeeklyReviewRequestSchema.safeParse({ weekStart: '2026-11-16' }).success).toBe(
      false,
    );
    expect(weeklyReflectionsSchema.safeParse({ worked: 'x'.repeat(2_001) }).success).toBe(false);
    expect(weeklyReflectionsSchema.safeParse({ worked: null, extra: true }).success).toBe(false);
    expect(updateWeeklyReviewRequestSchema.safeParse({ version: 1, reflections: {} }).success).toBe(
      true,
    );
    expect(updateWeeklyReviewRequestSchema.safeParse({ version: 0, reflections: {} }).success).toBe(
      false,
    );
  });

  it('pagina revisões salvas por cursor sem aceitar OFFSET', () => {
    expect(weeklyReviewListQuerySchema.safeParse({ limit: '10' }).data).toMatchObject({
      limit: 10,
    });
    expect(weeklyReviewListQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(weeklyReviewListQuerySchema.safeParse({ offset: 10 }).success).toBe(false);
  });
});
