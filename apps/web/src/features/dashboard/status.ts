import type { HealthResponse } from '@personal-os/shared';
import type { NavigationItem } from '@/lib/navigation';

export type AreaStatus =
  'active' | 'available' | 'no-data' | 'loading' | 'not-configured' | 'planned';

export interface AreaStatusContext {
  readonly health: HealthResponse | null;
  readonly counts: { passkeys: number; activeSessions: number };
  /** Sinal real de Estudos; ausente enquanto carrega ou em erro. */
  readonly studies?: { sessionCount: number };
  /** Sinal real de Objetivos; ausente enquanto carrega ou em erro. */
  readonly goals?: { total: number };
  /** Sinais reais de Execução; ausentes quando a consulta falha ou carrega. */
  readonly execution?: {
    activeProjects: number;
    taskSignals: number;
    projects: number;
  };
  /** Distingue o carregamento inicial de uma resposta válida sem dados. */
  readonly loading?: boolean;
}

type SignalCheck = (context: AreaStatusContext) => boolean;

/** Áreas com sinal nesta visão: só ficam ativas quando há dado real. */
const AREA_SIGNALS: Readonly<Record<string, SignalCheck>> = {
  overview: ({ health }) => health?.status === 'ok' && health.db === 'ok',
  goals: ({ goals }) => (goals?.total ?? 0) > 0,
  projects: ({ execution }) => (execution?.activeProjects ?? 0) > 0,
  tasks: ({ execution }) => (execution?.taskSignals ?? 0) > 0,
  execution: ({ execution }) =>
    execution !== undefined &&
    (execution.taskSignals > 0 || execution.activeProjects > 0 || execution.projects > 0),
  studies: ({ studies }) => (studies?.sessionCount ?? 0) > 0,
};

/**
 * O status só pode subir para "active" quando existe dado real vindo da API.
 * Áreas sem endpoint recebem o estado previsto no roadmap — nunca "ativo".
 */
export function deriveAreaStatus(item: NavigationItem, context: AreaStatusContext): AreaStatus {
  if (item.availability === 'planned') return 'planned';
  if (item.availability === 'not-configured') return 'not-configured';
  // Os contadores de configurações chegam com a sessão, antes das demais consultas.
  if (item.key === 'settings') {
    return context.counts.passkeys > 0 && context.counts.activeSessions > 0 ? 'active' : 'no-data';
  }
  if (context.loading === true) return 'loading';

  // Módulos sem sinal nesta visão não são "sem dados": o painel só não os consulta.
  const hasSignal = AREA_SIGNALS[item.key];
  if (hasSignal === undefined) return 'available';
  return hasSignal(context) ? 'active' : 'no-data';
}

export function areaStatusLabel(status: AreaStatus): string {
  switch (status) {
    case 'active':
      return 'Ativa';
    case 'available':
      return 'Disponível';
    case 'no-data':
      return 'Sem dados';
    case 'loading':
      return 'Carregando';
    case 'not-configured':
      return 'Não configurada';
    case 'planned':
      return 'Em preparação';
  }
}

export type CoverageState = 'loaded' | 'loading' | 'unavailable';

export interface DataCoverageItem {
  readonly key: 'api' | 'studies' | 'goals' | 'execution';
  readonly label: string;
  readonly state: CoverageState;
}

/**
 * Cobertura explícita das fontes usadas pela visão geral. `null` é indisponível,
 * nunca zero: ausência de resposta não é dado vazio.
 */
export function deriveDataCoverage(
  context: AreaStatusContext,
  executionLoading = false,
): DataCoverageItem[] {
  const loading = context.loading === true;
  function stateFor(present: boolean, areaLoading: boolean): CoverageState {
    if (loading || areaLoading) return 'loading';
    return present ? 'loaded' : 'unavailable';
  }
  return [
    { key: 'api', label: 'API', state: stateFor(context.health !== null, false) },
    { key: 'studies', label: 'Estudos', state: stateFor(context.studies !== undefined, false) },
    { key: 'goals', label: 'Objetivos', state: stateFor(context.goals !== undefined, false) },
    {
      key: 'execution',
      label: 'Execução',
      state: stateFor(context.execution !== undefined, executionLoading),
    },
  ];
}

export function coverageLabel(state: CoverageState): string {
  if (state === 'loaded') return 'Carregado';
  if (state === 'loading') return 'Carregando';
  return 'Indisponível';
}
