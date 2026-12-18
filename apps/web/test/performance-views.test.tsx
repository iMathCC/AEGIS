import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Icon } from '@/components/icons';
import { PerformanceDashboardView } from '@/features/performance/PerformanceDashboardView';
import { PerformanceDomainsView } from '@/features/performance/PerformanceDomainsView';
import { PerformanceExecutionView } from '@/features/performance/PerformanceExecutionView';
import { PerformancePatternsView } from '@/features/performance/PerformancePatternsView';
import { PerformanceReviewsView } from '@/features/performance/PerformanceReviewsView';
import { dashboard, emptyDashboard } from './performance-fixtures';

function renderView(node: ReactNode): string {
  return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe('páginas de desempenho longitudinal', () => {
  it('separa fatos, cálculos, hipóteses e simulações sem inventar números', () => {
    const overview = renderView(<PerformanceDashboardView dashboard={dashboard} />);
    expect(overview).toContain('Janelas e comparabilidade');
    expect(overview).toContain('Período corrente incompleto');
    expect(overview).toContain('Simulações explícitas');
    expect(overview).toContain('Limitações e classificações');
    expect(overview).not.toContain('NaN');
    expect(overview).not.toContain('undefined');

    const domains = renderView(<PerformanceDomainsView dashboard={dashboard} />);
    expect(domains).toContain('Evolução por domínio');
    expect(domains).toContain('Saúde e bem-estar');
    expect(domains).toContain('dados insuficientes');
    expect(domains).not.toContain('NaN');

    const patterns = renderView(<PerformancePatternsView dashboard={dashboard} />);
    expect(patterns).toContain('Padrões com amostra mínima');
    expect(patterns).toContain('causalidade: not_claimed');
    expect(patterns).toContain('não é previsão nem recomendação');
    expect(patterns).not.toContain('NaN');
  });

  it('mantém estimativa, tempo medido e capacidade como grandezas distintas', () => {
    const html = renderView(<PerformanceExecutionView dashboard={dashboard} />);
    expect(html).toContain('Planejado versus executado');
    expect(html).toContain('Estimativa somada');
    expect(html).toContain('Tempo medido');
    expect(html).toContain('dados insuficientes');
    expect(html).toContain('Capacidade declarada');
    expect(html).toContain('Estimativa não é tempo medido');
    expect(html).not.toContain('NaN');
  });

  it('exibe revisão, snapshot imutável e versões de algoritmos', () => {
    const html = renderView(<PerformanceReviewsView dashboard={dashboard} />);
    expect(html).toContain('Revisão de desempenho');
    expect(html).toContain('Snapshot longitudinal');
    expect(html).toContain('snap_teste_estavel');
    expect(html).toContain('imutável: true');
    expect(html).toContain('Versões dos algoritmos');
    expect(html).not.toContain('NaN');
  });

  it('mostra estados vazios e sinaliza series recortadas', () => {
    const html = renderView(<PerformanceDashboardView dashboard={emptyDashboard} />);
    expect(html).toContain('Sem série suficiente');
    expect(html).toContain('Sem comparação');
    expect(html).toContain('recortadas no limite de pontos');
    expect(html).not.toContain('NaN');
  });

  it('usa apenas texto interpolado pelo React e ícones com nome acessível oculto', () => {
    const html = renderView(
      <>
        <Icon name="performance" />
        <PerformanceDashboardView dashboard={dashboard} />
      </>,
    );
    expect(html).not.toContain('dangerouslySetInnerHTML');
    expect(html).not.toContain('SENTINELA');
    expect(html).toContain('aria-hidden="true"');
  });
});
