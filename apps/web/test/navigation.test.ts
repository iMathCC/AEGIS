import { describe, expect, it } from 'vitest';
import {
  availabilityLabel,
  findNavigationItem,
  isPathActive,
  DESTINATIONS,
  MORE_ITEMS,
  SETTINGS_ITEM,
  destinationFor,
  NAVIGATION_GROUPS,
  NAVIGATION_ITEMS,
} from '@/lib/navigation';

describe('navegação principal', () => {
  it('expõe áreas com caminhos únicos e grupos conhecidos', () => {
    expect(NAVIGATION_ITEMS.length).toBeGreaterThan(0);
    expect(new Set(NAVIGATION_ITEMS.map((item) => item.path)).size).toBe(NAVIGATION_ITEMS.length);
    expect(new Set(NAVIGATION_ITEMS.map((item) => item.key)).size).toBe(NAVIGATION_ITEMS.length);
    expect(NAVIGATION_GROUPS.map((group) => group.id)).toEqual(['core', 'life', 'system']);
  });

  it('inclui as rotas principais do D36/D37 como disponíveis', () => {
    const available = new Set(
      NAVIGATION_ITEMS.filter((item) => item.availability === 'available').map((item) => item.key),
    );
    const keys = ['overview', 'dailyReview', 'observations', 'studies', 'settings'] as const;
    for (const key of keys) {
      expect(available.has(key)).toBe(true);
    }
  });

  it('apresenta o Cockpit como home e mantém um único item de operação diária', () => {
    const cockpit = findNavigationItem('/');
    expect(cockpit).toMatchObject({ key: 'overview', label: 'Hoje', path: '/' });
    expect(NAVIGATION_ITEMS.some((item) => item.key === 'today')).toBe(false);
    expect(NAVIGATION_ITEMS.some((item) => item.path === '/hoje')).toBe(false);
    expect(findNavigationItem('/visao-geral')).toBeUndefined();
  });

  it('resolve a rota ativa sem confundir a raiz com os demais caminhos', () => {
    expect(isPathActive('/', '/')).toBe(true);
    expect(isPathActive('/configuracoes', '/')).toBe(false);
    expect(isPathActive('/objetivos/novo', '/objetivos')).toBe(true);
    expect(findNavigationItem('/financas')?.key).toBe('finance');
  });

  it('retorna indefinido para rotas inexistentes e rótulos honestos para estados', () => {
    expect(findNavigationItem('/inexistente')).toBeUndefined();
    expect(availabilityLabel('available')).toBe('Disponível');
    expect(availabilityLabel('not-configured')).toBe('Não configurada');
    expect(availabilityLabel('planned')).toBe('Em preparação');
  });

  it('organiza tudo em cinco destinos + Mais + Configurações, sem perder nem duplicar itens', () => {
    expect(DESTINATIONS.map((d) => d.id)).toEqual(['today', 'week', 'plan', 'review', 'life']);
    const keys = [
      ...DESTINATIONS.flatMap((d) => d.keys),
      ...MORE_ITEMS.map((item) => item.key),
      ...(SETTINGS_ITEM ? [SETTINGS_ITEM.key] : []),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(NAVIGATION_ITEMS.map((item) => item.key).sort());
  });

  it('resolve o destino pela rota, inclusive páginas-índice', () => {
    expect(destinationFor('/')?.id).toBe('today');
    expect(destinationFor('/planejamento/semana')?.id).toBe('week');
    expect(destinationFor('/objetivos')?.id).toBe('plan');
    expect(destinationFor('/planejar')?.id).toBe('plan');
    expect(destinationFor('/revisao-diaria')?.id).toBe('review');
    expect(destinationFor('/estudos')?.id).toBe('life');
    expect(destinationFor('/vida')?.id).toBe('life');
    expect(destinationFor('/inexistente')).toBeUndefined();
  });
});
