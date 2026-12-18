import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dashboardData = {
  today: '2026-11-25',
  periods: {
    comparison: 'month' as const,
    label: 'Mês',
    current: { from: '2026-11-01', to: '2026-11-25' },
    previous: { from: '2026-10-01', to: '2026-10-25' },
    currentDays: 25,
    previousDays: 25,
    equivalent: true,
    currentCompleteness: 'incomplete' as const,
    previousCompleteness: 'complete' as const,
    comparable: true,
    limitations: [],
    algorithmVersion: 'period-v1',
  },
  deviations: [
    {
      id: 'd1',
      kind: 'execution_pressure',
      severity: 'attention' as const,
      area: 'execution',
      title: 'Pressão de execução observada',
      summary: '2 tarefa(s) atrasada(s), 1 bloqueada(s).',
      observed: 'Atrasadas: 2; bloqueadas: 1; abertas: 5.',
      expected: 'Backlog executável.',
      gap: 'Há sinais de atrito na execução.',
      confidence: 'medium' as const,
      confidenceScore: 0.7,
      period: { from: '2026-11-01', to: '2026-11-25' },
      evidence: [],
      sources: ['tasks'],
      limitations: ['Contagens não indicam causa raiz.'],
      algorithmVersion: 'adaptation-deviation-v1',
    },
  ],
  impacts: [],
  constraints: [],
  proposals: [
    {
      id: 'p1',
      status: 'open' as const,
      kind: 'execution',
      title: 'Adaptar execução para reduzir atrito',
      summary: '2 tarefa(s) atrasada(s), 1 bloqueada(s).',
      reason: 'Há sinais de atrito na execução.',
      recommendedAction: 'Focar no crítico',
      severity: 'attention' as const,
      confidence: 'medium' as const,
      confidenceScore: 0.7,
      period: { from: '2026-11-01', to: '2026-11-25' },
      deviationIds: ['d1'],
      impactIds: [],
      constraints: [],
      alternatives: [
        {
          id: 'a1',
          label: 'Focar no crítico',
          description: 'Priorizar tarefas atrasadas.',
          tradeoffs: ['Menor avanço em itens não críticos.'],
          expectedEffect: 'Redução de atrasos.',
          effortMinutes: 30,
          risk: 'attention' as const,
          confidence: 'medium' as const,
          limitations: [],
          algorithmVersion: 'adaptation-alternative-v1',
        },
      ],
      simulations: [
        {
          id: 's1',
          alternativeId: 'a1',
          label: 'Simulação: Focar no crítico',
          baseline: '2 atrasadas.',
          projected: 'Estimativa heurística: ~1 atrasada.',
          delta: 'Possível redução de 1 atraso.',
          assumptions: ['Simulação determinística; não é previsão.'],
          limitations: ['Resultado simulado não é compromisso nem previsão garantida.'],
          confidence: 'medium' as const,
          algorithmVersion: 'adaptation-simulation-v1',
        },
      ],
      evidence: [],
      sources: ['tasks'],
      limitations: ['Ausência de registro não é tratada como zero.'],
      cannotConclude: [],
      algorithmVersion: 'adaptation-proposal-v1',
    },
  ],
  algorithms: { deviation: 'adaptation-deviation-v1' },
  limitations: ['Nenhuma ação é executada automaticamente.'],
};

vi.mock('@/features/adaptation/use-adaptation', () => ({
  useAdaptationDashboard: () => ({
    data: dashboardData,
    loading: false,
    message: null,
    reload: () => {},
  }),
  useAdaptationHistory: () => ({
    items: [],
    loading: false,
    loadingMore: false,
    message: null,
    hasMore: false,
    loadMore: () => {},
    reload: () => {},
  }),
  submitAdaptationDecision: vi.fn(),
}));

import { AdaptationPage } from '@/features/adaptation/AdaptationPage';

function renderView(node: ReactNode): string {
  return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe('Adaptação pessoal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renderiza painel com limitações e sem ação automática', () => {
    const html = renderView(<AdaptationPage />);
    expect(html).toContain('Adaptação pessoal');
    expect(html).toContain('Nenhuma ação é executada automaticamente');
    expect(html).toContain('Desvios detectados');
    expect(html).toContain('Pressão de execução observada');
  });

  it('expõe navegação por abas e ações explícitas de decisão', () => {
    const html = renderView(<AdaptationPage />);
    expect(html).toContain('Painel');
    expect(html).toContain('Propostas');
    expect(html).toContain('Cenários');
    expect(html).toContain('Histórico');
    expect(html).toContain('Atualizar');
  });
});
