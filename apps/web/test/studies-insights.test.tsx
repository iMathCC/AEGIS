import { renderToStaticMarkup } from 'react-dom/server';
import type { StudiesDashboardData } from '@personal-os/shared';
import { describe, expect, it } from 'vitest';
import { comparisonOption, evolutionOption } from '@/components/charts/chart-options';
import { StudiesInsights } from '@/features/studies/StudiesInsights';
import { formatDelta, formatMinutes } from '@/features/studies/format';

const dashboard: StudiesDashboardData = {
  period: {
    from: '2026-11-01',
    to: '2026-11-30',
    previousFrom: '2026-10-02',
    previousTo: '2026-10-31',
    timezone: 'America/Sao_Paulo',
  },
  summary: { totalMinutes: 150, sessionCount: 3, daysStudied: 2, averageMinutes: 50 },
  series: [
    { date: '2026-11-01', value: 90, sampleCount: 2 },
    { date: '2026-11-02', value: null, sampleCount: 0 },
  ],
  byCourse: [{ courseId: null, title: null, minutes: 150, sessionCount: 3 }],
  comparison: {
    totalMinutes: { current: 150, previous: 0, difference: 150, changePercent: null },
    sessionCount: { current: 3, previous: 2, difference: 1, changePercent: 50 },
    daysStudied: { current: 2, previous: 2, difference: 0, changePercent: 0 },
  },
  goals: [],
  algorithms: { studyMinutes: 'study-minutes-v1', goalProgress: 'goal-minutes-progress-v1' },
  generatedAt: '2026-11-30T12:00:00.000Z',
  truncated: false,
};

describe('visualização de Estudos', () => {
  it('gera opções de evolução sem conectar pontos ausentes', () => {
    const option = evolutionOption(dashboard);
    expect(option.animation).toBe(false);
    expect(option.xAxis).toMatchObject({ data: ['11-01', '11-02'] });
    expect(option.series).toMatchObject([{ type: 'line', data: [90, null], connectNulls: false }]);
  });

  it('gera comparação entre os dois períodos sem inventar percentual', () => {
    const option = comparisonOption(dashboard);
    expect(option.series).toMatchObject([{ type: 'bar', data: [0, 150] }]);
    expect(formatDelta(dashboard.comparison.totalMinutes)).toContain('base sem dados');
    expect(formatMinutes(150)).toBe('2 h 30 min');
  });

  it('mostra estados vazios explícitos quando não há metas nem evolução', () => {
    const empty: StudiesDashboardData = {
      ...dashboard,
      summary: { totalMinutes: 0, sessionCount: 0, daysStudied: 0, averageMinutes: null },
      series: [],
      byCourse: [],
    };
    const html = renderToStaticMarkup(<StudiesInsights dashboard={empty} />);
    expect(html).toContain('Ainda não há evolução para este filtro');
    expect(html).toContain('Nenhuma meta cadastrada');
    expect(html).toContain('Nenhum curso com registro no período');
    expect(html).not.toContain('R$');
  });

  it('avisa explicitamente quando o período foi truncado', () => {
    const html = renderToStaticMarkup(
      <StudiesInsights dashboard={{ ...dashboard, truncated: true }} />,
    );
    expect(html).toContain('Dados parciais');
    expect(html).toContain('10.000 observações');
  });
});
