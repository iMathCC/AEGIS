import { describe, expect, it } from 'vitest';
import type { IntelligenceMetricDto, ProjectionDto, TrendDto } from '@personal-os/shared';
import { formatMetricValue, formatTrend, formatProjection } from '@/features/intelligence/format';
import { previousWeekStart, weekStartFor } from '@/features/review/time';

const PERIOD = { from: '2026-11-16', to: '2026-11-22' };

function metric(value: number | null, kind: 'observed' | 'unavailable'): IntelligenceMetricDto {
  return {
    id: 'study_minutes',
    name: 'Minutos de estudo',
    area: 'studies',
    kind,
    value,
    unit: 'min',
    period: PERIOD,
    referenceDate: '2026-11-22',
    source: 'study_sessions',
    coverage: null,
    confidence: null,
    algorithmVersion: 'intel-metric-v1',
  };
}

function trend(overrides: Partial<TrendDto> = {}): TrendDto {
  return {
    id: 'study_minutes',
    label: 'Minutos de estudo',
    area: 'studies',
    status: 'ok',
    reason: null,
    direction: 'up',
    observedPoints: 3,
    firstValue: 10,
    lastValue: 20,
    absoluteChange: 10,
    changePercent: 100,
    stable: false,
    window: PERIOD,
    algorithmVersion: 'intel-trend-v1',
    ...overrides,
  };
}

function projection(overrides: Partial<ProjectionDto> = {}): ProjectionDto {
  return {
    id: 'study_minutes',
    label: 'Minutos de estudo',
    area: 'studies',
    unit: 'min',
    status: 'available',
    reason: null,
    method: 'linear_regression',
    window: PERIOD,
    horizonDays: 7,
    projectedValue: 110,
    dataPoints: 4,
    limitations: [],
    confidence: 1,
    algorithmVersion: 'intel-projection-linear-v1',
    ...overrides,
  };
}

describe('formatação de inteligência', () => {
  it('não transforma dado ausente em zero', () => {
    expect(formatMetricValue(metric(null, 'unavailable'))).toBe('Sem dados');
    expect(formatMetricValue(metric(90, 'observed'))).toBe('90 min');
  });

  it('explica variação percentual indefinida e histórico insuficiente', () => {
    expect(formatTrend(trend({ changePercent: null }))).toContain('variação percentual indefinida');
    expect(
      formatTrend(trend({ status: 'insufficient_data', reason: 'Histórico insuficiente.' })),
    ).toBe('Histórico insuficiente.');
  });

  it('deixa projeções insuficientes explícitas', () => {
    expect(
      formatProjection(
        projection({
          status: 'insufficient_data',
          reason: 'Histórico insuficiente.',
          projectedValue: null,
        }),
      ),
    ).toBe('Histórico insuficiente.');
    expect(formatProjection(projection())).toContain('110 min em 7 dias');
  });
});

describe('semanas locais da revisão', () => {
  it('usa segunda-feira ISO sem depender do fuso do navegador', () => {
    expect(weekStartFor('2026-11-22')).toBe('2026-11-16');
    expect(weekStartFor('2026-11-23')).toBe('2026-11-23');
    expect(previousWeekStart('2026-11-16')).toBe('2026-11-09');
  });
});
