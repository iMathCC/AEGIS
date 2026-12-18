import { describe, expect, it } from 'vitest';
import {
  performanceComparisonOption,
  performanceSeriesOption,
} from '@/features/performance/performance-chart-options';
import {
  buildPerformanceQuery,
  formatChange,
  formatCents,
  formatPercent,
  INSUFFICIENT_DATA,
  observedPointCount,
  performanceQueryKey,
  periodDays,
  type PerformanceSelection,
} from '@/features/performance/format';
import { dashboard } from './performance-fixtures';

const SELECTION: PerformanceSelection = {
  comparison: 'month',
  from: '2026-11-01',
  to: '2026-11-07',
  reviewKind: 'monthly',
};

describe('formatação e opções de gráfico de desempenho', () => {
  it('só envia datas completas e gera chave estável para a consulta', () => {
    expect(buildPerformanceQuery(SELECTION)).toEqual({
      comparison: 'month',
      from: '2026-11-01',
      to: '2026-11-07',
      reviewKind: 'monthly',
    });
    expect(buildPerformanceQuery({ ...SELECTION, from: '', to: '2026-11-07' })).toEqual({
      comparison: 'month',
      reviewKind: 'monthly',
    });
    expect(performanceQueryKey(SELECTION)).toBe('monthly|month|2026-11-01|2026-11-07');
  });

  it('não transforma ausência em zero nem inventa percentual', () => {
    expect(formatCents(null)).toBe(INSUFFICIENT_DATA);
    expect(formatPercent(null)).toBe(INSUFFICIENT_DATA);
    expect(formatChange(null)).toBe(INSUFFICIENT_DATA);
    expect(formatCents(12_345)).toContain('R$');
    expect(formatChange(50)).toBe('50%');
    expect(periodDays({ from: '2026-11-01', to: '2026-11-07' })).toBe(7);
    expect(periodDays({ from: '2026-11-07', to: '2026-11-01' })).toBe(0);
  });

  it('preserva lacunas nas opções de gráfico e não carrega runtime de ECharts', () => {
    const indicator = dashboard.indicators[0];
    if (indicator === undefined) throw new Error('Fixture incompleta.');
    const option = performanceSeriesOption(indicator) as {
      series: Array<{ data: Array<number | null>; connectNulls: boolean }>;
    };
    expect(observedPointCount(indicator)).toBe(6);
    expect(option.series[0]?.data).toContain(null);
    expect(option.series[0]?.connectNulls).toBe(false);

    const comparison = performanceComparisonOption(dashboard.indicators) as {
      series: Array<{ data: Array<number | null>; type: string }>;
    };
    expect(comparison.series.map((serie) => serie.type)).toEqual(['bar', 'bar']);
    expect(comparison.series[0]?.data).toContain(120);
  });
});
