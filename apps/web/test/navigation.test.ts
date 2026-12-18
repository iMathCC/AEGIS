import { describe, expect, it } from 'vitest';
import {
  availabilityLabel,
  findNavigationItem,
  isCurrentNavigationItem,
  isPathActive,
  NAVIGATION_GROUPS,
  NAVIGATION_ITEMS,
} from '@/lib/navigation';

describe('navegação principal', () => {
  it('expõe as áreas previstas, com caminhos únicos', () => {
    expect(NAVIGATION_ITEMS).toHaveLength(35);
    expect(new Set(NAVIGATION_ITEMS.map((item) => item.path)).size).toBe(35);
    expect(NAVIGATION_GROUPS.map((group) => group.id)).toEqual(['core', 'life', 'system']);
  });

  it('marca núcleo, inteligência, revisão, estudos e configurações como disponíveis', () => {
    const available = NAVIGATION_ITEMS.filter((item) => item.availability === 'available').map(
      (item) => item.key,
    );
    expect(available).toEqual([
      'overview',
      'today',
      'goals',
      'projects',
      'tasks',
      'execution',
      'intelligence',
      'refresh',
      'shield',
      'arrow',
      'clock',
      'performance',
      'performanceDomains',
      'performanceExecution',
      'performancePatterns',
      'performanceReviews',
      'adaptation',
      'review',
      'dailyReview',
      'observations',
      'strategy',
      'planning',
      'cycles',
      'capacity',
      'scenarios',
      'studies',
      'finance',
      'health',
      'training',
      'knowledge',
      'time',
      'imports',
      'integration',
      'settings',
    ]);
    expect(NAVIGATION_ITEMS.some((item) => item.availability === 'planned')).toBe(true);
  });

  it('resolve a rota ativa sem confundir a raiz com os demais caminhos', () => {
    expect(isPathActive('/', '/')).toBe(true);
    expect(isPathActive('/configuracoes', '/')).toBe(false);
    expect(isPathActive('/objetivos/novo', '/objetivos')).toBe(true);
    expect(findNavigationItem('/hoje')?.key).toBe('today');
    expect(findNavigationItem('/revisao-diaria')?.key).toBe('dailyReview');
    expect(findNavigationItem('/observacoes')?.key).toBe('observations');
    expect(findNavigationItem('/tarefas')?.key).toBe('tasks');
    expect(findNavigationItem('/execucao')?.key).toBe('execution');
    expect(findNavigationItem('/inteligencia')?.key).toBe('intelligence');
    expect(findNavigationItem('/inteligencia/vida')?.key).toBe('refresh');
    expect(findNavigationItem('/inteligencia/alertas')?.key).toBe('shield');
    expect(findNavigationItem('/inteligencia/decisoes')?.key).toBe('arrow');
    expect(findNavigationItem('/inteligencia/revisoes')?.key).toBe('clock');
    expect(findNavigationItem('/desempenho')?.key).toBe('performance');
    expect(findNavigationItem('/desempenho/domínios')?.key).toBe('performanceDomains');
    expect(findNavigationItem('/desempenho/execução')?.key).toBe('performanceExecution');
    expect(findNavigationItem('/desempenho/padrões')?.key).toBe('performancePatterns');
    expect(findNavigationItem('/desempenho/revisões')?.key).toBe('performanceReviews');
    expect(findNavigationItem('/adaptacao')?.key).toBe('adaptation');
    expect(findNavigationItem('/revisao')?.key).toBe('review');
    expect(findNavigationItem('/financas')?.key).toBe('finance');
    expect(findNavigationItem('/leitura')?.key).toBe('knowledge');
    expect(findNavigationItem('/importacoes')?.key).toBe('imports');
    expect(findNavigationItem('/integracao')?.key).toBe('integration');
  });

  it('destaca apenas a rota filha mais específica', () => {
    const active = NAVIGATION_ITEMS.filter((item) =>
      isCurrentNavigationItem('/inteligencia/vida', item),
    );
    expect(active.map((item) => item.key)).toEqual(['refresh']);
    expect(
      NAVIGATION_ITEMS.filter((item) => isCurrentNavigationItem('/desempenho/domínios', item)).map(
        (item) => item.key,
      ),
    ).toEqual(['performanceDomains']);
    expect(
      NAVIGATION_ITEMS.filter((item) => isCurrentNavigationItem('/objetivos', item)).map(
        (item) => item.key,
      ),
    ).toEqual(['goals']);
  });

  it('retorna indefinido para rotas inexistentes e rótulos honestos para estados', () => {
    expect(findNavigationItem('/inexistente')).toBeUndefined();
    expect(availabilityLabel('available')).toBe('Disponível');
    expect(availabilityLabel('not-configured')).toBe('Não configurada');
    expect(availabilityLabel('planned')).toBe('Em preparação');
  });
});
