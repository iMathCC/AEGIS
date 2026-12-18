import type { HealthResponse } from '@personal-os/shared';
import { describe, expect, it } from 'vitest';
import { NAVIGATION_ITEMS } from '@/lib/navigation';
import {
  areaStatusLabel,
  coverageLabel,
  deriveAreaStatus,
  deriveDataCoverage,
} from '@/features/dashboard/status';

const healthy: HealthResponse = {
  status: 'ok',
  db: 'ok',
  version: '0.1.0',
  time: '2026-11-21T12:00:00.000Z',
};

const counts = { passkeys: 1, activeSessions: 1 };

describe('status das áreas do dashboard', () => {
  it('só marca uma área como ativa quando há dado real da API', () => {
    const overview = NAVIGATION_ITEMS.find((item) => item.key === 'overview');
    const settings = NAVIGATION_ITEMS.find((item) => item.key === 'settings');
    expect(overview).toBeDefined();
    expect(settings).toBeDefined();
    if (!overview || !settings) return;

    expect(deriveAreaStatus(overview, { health: healthy, counts })).toBe('active');
    expect(deriveAreaStatus(settings, { health: healthy, counts })).toBe('active');
    expect(deriveAreaStatus(overview, { health: null, counts })).toBe('no-data');
    expect(
      deriveAreaStatus(settings, { health: healthy, counts: { passkeys: 0, activeSessions: 0 } }),
    ).toBe('no-data');
  });

  it('só marca estudos como ativo quando a API devolve sessões reais', () => {
    const studies = NAVIGATION_ITEMS.find((item) => item.key === 'studies');
    expect(studies).toBeDefined();
    if (!studies) return;

    expect(deriveAreaStatus(studies, { health: healthy, counts })).toBe('no-data');
    expect(
      deriveAreaStatus(studies, { health: healthy, counts, studies: { sessionCount: 0 } }),
    ).toBe('no-data');
    expect(
      deriveAreaStatus(studies, { health: healthy, counts, studies: { sessionCount: 3 } }),
    ).toBe('active');
    expect(deriveAreaStatus(studies, { health: healthy, counts, loading: true })).toBe('loading');
  });

  it('só marca projetos, tarefas e execução como ativos com sinais reais da API', () => {
    const projects = NAVIGATION_ITEMS.find((item) => item.key === 'projects');
    const tasks = NAVIGATION_ITEMS.find((item) => item.key === 'tasks');
    const execution = NAVIGATION_ITEMS.find((item) => item.key === 'execution');
    expect(projects).toBeDefined();
    expect(tasks).toBeDefined();
    expect(execution).toBeDefined();
    if (!projects || !tasks || !execution) return;

    const signals = { activeProjects: 1, taskSignals: 2, projects: 3 };
    expect(deriveAreaStatus(projects, { health: healthy, counts })).toBe('no-data');
    expect(deriveAreaStatus(tasks, { health: healthy, counts })).toBe('no-data');
    expect(deriveAreaStatus(execution, { health: healthy, counts })).toBe('no-data');
    expect(deriveAreaStatus(projects, { health: healthy, counts, execution: signals })).toBe(
      'active',
    );
    expect(deriveAreaStatus(tasks, { health: healthy, counts, execution: signals })).toBe('active');
    expect(deriveAreaStatus(execution, { health: healthy, counts, execution: signals })).toBe(
      'active',
    );
    expect(
      deriveAreaStatus(projects, {
        health: healthy,
        counts,
        execution: { ...signals, activeProjects: 0 },
        loading: true,
      }),
    ).toBe('loading');
  });

  it('não rotula módulos disponíveis sem sinal no dashboard como sem dados', () => {
    const available = NAVIGATION_ITEMS.filter((item) => item.availability === 'available');
    const withoutSpecificSignal = available.filter(
      (item) =>
        !['overview', 'goals', 'projects', 'tasks', 'execution', 'settings', 'studies'].includes(
          item.key,
        ),
    );
    expect(withoutSpecificSignal.length).toBeGreaterThan(5);
    for (const item of withoutSpecificSignal) {
      expect(deriveAreaStatus(item, { health: healthy, counts })).toBe('available');
      expect(deriveAreaStatus(item, { health: healthy, counts, loading: true })).toBe('loading');
    }
  });

  it('nunca inventa atividade em módulos sem endpoint', () => {
    const planned = NAVIGATION_ITEMS.filter((item) => item.availability === 'planned');
    const notConfigured = NAVIGATION_ITEMS.filter((item) => item.availability === 'not-configured');

    expect(planned).not.toHaveLength(0);
    for (const item of [...planned, ...notConfigured]) {
      expect(deriveAreaStatus(item, { health: healthy, counts })).not.toBe('active');
    }
  });

  it('reflete banco indisponível como ausência de dado', () => {
    const overview = NAVIGATION_ITEMS.find((item) => item.key === 'overview');
    expect(overview).toBeDefined();
    if (!overview) return;
    const degraded: HealthResponse = { ...healthy, status: 'degraded', db: 'unavailable' };
    expect(deriveAreaStatus(overview, { health: degraded, counts })).toBe('no-data');
  });

  it('distingue carregamento de ausência de dados na visão geral', () => {
    const overview = NAVIGATION_ITEMS.find((item) => item.key === 'overview');
    expect(overview).toBeDefined();
    if (!overview) return;

    expect(deriveAreaStatus(overview, { health: null, counts, loading: true })).toBe('loading');
    expect(deriveAreaStatus(overview, { health: null, counts, loading: false })).toBe('no-data');
    expect(deriveAreaStatus(overview, { health: healthy, counts, loading: true })).toBe('loading');
    expect(deriveAreaStatus(overview, { health: healthy, counts, loading: false })).toBe('active');
  });

  it('mantém nulo como indisponível na cobertura de dados', () => {
    const coverage = deriveDataCoverage({ health: null, counts }, false);
    expect(coverage.map((item) => item.state)).toEqual([
      'unavailable',
      'unavailable',
      'unavailable',
      'unavailable',
    ]);

    const partial = deriveDataCoverage(
      { health: healthy, counts, goals: { total: 0 }, studies: { sessionCount: 0 } },
      true,
    );
    expect(partial.map((item) => item.state)).toEqual(['loaded', 'loaded', 'loaded', 'loading']);
    expect(partial.map((item) => coverageLabel(item.state))).toEqual([
      'Carregado',
      'Carregado',
      'Carregado',
      'Carregando',
    ]);
  });

  it('oferece rótulos estáveis para cada estado', () => {
    expect([
      areaStatusLabel('active'),
      areaStatusLabel('available'),
      areaStatusLabel('no-data'),
      areaStatusLabel('loading'),
      areaStatusLabel('not-configured'),
      areaStatusLabel('planned'),
    ]).toEqual([
      'Ativa',
      'Disponível',
      'Sem dados',
      'Carregando',
      'Não configurada',
      'Em preparação',
    ]);
  });
});
