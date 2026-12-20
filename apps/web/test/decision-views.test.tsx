import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Icon } from '@/components/icons';
import { DecisionAlertsView } from '@/features/decision/DecisionAlertsView';
import { DecisionDashboardView } from '@/features/decision/DecisionDashboardView';
import { DecisionDecisionsView } from '@/features/decision/DecisionDecisionsView';
import { DecisionReviewsView } from '@/features/decision/DecisionReviewsView';
import { EMPTY_ALERT_FILTERS } from '@/features/decision/format';
import { alert, catalog, dashboard, nextAction, recommendation, review } from './decision-fixtures';

function renderView(node: ReactNode): string {
  return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe('painel integrado de decisão', () => {
  it('renderiza dados parciais sem inventar números', () => {
    const html = renderView(<DecisionDashboardView dashboard={dashboard} />);
    expect(html).toContain('Fatos registrados');
    expect(html).toContain('Finanças');
    expect(html).toMatch(/Capacidade semanal<\/dt><dd[^>]*>dados insuficientes/);
    expect(html).toContain('Dados insuficientes (insufficient_data)');
    expect(html).toContain('Períodos de duração equivalente.');
    expect(html).not.toContain('anterior 0');
    expect(html).not.toContain('NaN');

    const nonEquivalent = renderView(
      <DecisionDashboardView
        dashboard={{ ...dashboard, periods: { ...dashboard.periods, equivalent: false } }}
      />,
    );
    expect(nonEquivalent).toContain('comparação limitada');
  });

  it('exibe a próxima ação, as relações e a evidência completa', () => {
    const html = renderView(<DecisionDashboardView dashboard={dashboard} />);
    expect(html).toContain('Próxima melhor ação');
    expect(html).toContain(nextAction.title);
    expect(html).toContain('causality: not_claimed');
    expect(html).toContain('Confiança');
    expect(html).toContain('Identificado');
    expect(html).toContain('Cálculo');
    expect(html).toContain('Dados ausentes');
    expect(html).toContain('Fontes');
    expect(html).toContain('Versão do algoritmo');
    expect(html).toContain('O que não é possível concluir');
  });

  it('mantém estados vazios explícitos quando não há indicadores', () => {
    const empty = {
      ...dashboard,
      areas: [],
      comparisons: [],
      crossDomainSummary: [],
      limitations: [],
      algorithms: {},
    };
    const html = renderView(<DecisionDashboardView dashboard={empty} />);
    expect(html).toContain('Nenhum indicador disponível');
    expect(html).toContain('Nenhuma comparação com dados suficientes');
    expect(html).toContain('Nenhuma relação entre domínios estimada');
  });
});

describe('página de alertas', () => {
  const baseProps = {
    alerts: [alert],
    filters: EMPTY_ALERT_FILTERS,
    pendingIds: [],
    message: null,
    hasMore: false,
    loadingMore: false,
    onFiltersChange: () => {},
    onAcknowledge: () => {},
    onDismiss: () => {},
    onLoadMore: () => {},
  };

  it('oferece filtros e ações com rótulos acessíveis e foco visível', () => {
    const html = renderView(<DecisionAlertsView {...baseProps} />);
    expect(html).toContain('aria-label="Filtros de alertas"');
    expect(html).toContain('for="decision-alert-severity"');
    expect(html).toContain('for="decision-alert-from"');
    expect(html).toContain('Gravidade');
    expect(html).toContain('Período de comparação');
    expect(html).toContain(`aria-label="Reconhecer alerta ${alert.title}"`);
    expect(html).toContain(`aria-label="Dispensar alerta ${alert.title}"`);
    expect(html).toContain('min-h-11');
    expect(html).toContain('focus-visible:ring-2');
    expect(html).toContain('Explicação do alerta');
    expect(html).not.toContain('disabled=""');
  });

  it('desabilita as ações enquanto a mutação está pendente ou o alerta já foi decidido', () => {
    const pending = renderView(<DecisionAlertsView {...baseProps} pendingIds={[alert.id]} />);
    expect(pending).toMatch(/aria-label="Reconhecer alerta [^"]+"[^>]*disabled=""/);
    expect(pending).toMatch(/aria-label="Dispensar alerta [^"]+"[^>]*disabled=""/);

    const settled = renderView(
      <DecisionAlertsView
        {...baseProps}
        alerts={[{ ...alert, state: 'acknowledged', stateVersion: 4 }]}
      />,
    );
    expect(settled).toContain('Reconhecido');
    expect(settled).toMatch(/aria-label="Reconhecer alerta [^"]+"[^>]*disabled=""/);
  });

  it('não injeta HTML recebido da API', () => {
    const malicious = {
      ...alert,
      title: '<script>alert(1)</script>',
      explanation: { ...alert.explanation, identified: '<img src=x onerror=alert(1)>' },
    };
    const html = renderView(<DecisionAlertsView {...baseProps} alerts={[malicious]} />);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
  });
});

describe('página de decisões', () => {
  it('compara prioridades e linka a evidência do alerta', () => {
    const html = renderView(
      <DecisionDecisionsView
        recommendations={[recommendation]}
        nextActions={[nextAction]}
        crossDomain={dashboard.crossDomainSummary}
        catalog={catalog}
      />,
    );
    expect(html).toContain('Recomendações ranqueadas');
    expect(html).toContain('Prioridade declarada');
    expect(html).toContain('Prioridade sugerida');
    expect(html).toContain('2 de 5');
    expect(html).toContain('4 de 5');
    expect(html).toContain('Impacto esperado');
    expect(html).toContain('Evidência e cálculo');
    expect(html).toContain('Ver evidência do alerta');
    expect(html).toContain('/inteligencia/alertas?alert=alert-1');
    expect(html).toContain('Próximas ações');
    expect(html).toContain('Catálogo de análises');
    expect(html).toContain('causalidade: not_claimed');
  });
});

describe('página de revisões de desempenho', () => {
  it('separa observado, calculado e insuficiente e indica snapshot persistido', () => {
    const html = renderView(<DecisionReviewsView review={review} onKindChange={() => {}} />);
    expect(html).toContain('aria-label="Tipo de revisão"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Observado');
    expect(html).toContain('Calculado');
    expect(html).toContain('Dados insuficientes');
    expect(html).toContain('Snapshot persistido');
    expect(html).toContain('Comparações');
    expect(html).toContain('dados insuficientes');
    expect(html).not.toContain('NaN');
  });

  it('informa quando não há snapshot persistido', () => {
    const html = renderView(
      <DecisionReviewsView
        review={{ ...review, persistedSnapshot: false }}
        onKindChange={() => {}}
      />,
    );
    expect(html).toContain('Sem snapshot persistido');
  });
});

describe('ícones das rotas de decisão', () => {
  it('reaproveita ícones já existentes no componente de ícones', () => {
    const html = renderToStaticMarkup(
      <>
        <Icon name="refresh" />
        <Icon name="shield" />
        <Icon name="arrow" />
        <Icon name="clock" />
      </>,
    );
    expect(html.match(/<svg/g)).toHaveLength(4);
    expect(html).not.toContain('undefined');
  });
});
