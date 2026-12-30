import { lazy, Suspense, type ComponentType } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { EmptyState, LoadingPanel } from '@/components/states';
import { Icon } from '@/components/icons';
import type { AccountSummary } from '@/features/auth/use-session';
import { PlannedPage } from '@/features/planned/PlannedPage';
import { HubPage } from '@/features/hubs/HubPage';
import { loadPageModule } from '@/lib/load-module';
import { DESTINATIONS, NAVIGATION_ITEMS, type NavigationItem } from '@/lib/navigation';

/**
 * Cada tela é um arquivo próprio, baixado quando a tela é aberta. A do endereço atual começa a
 * baixar já, junto com a verificação da sessão.
 */
function lazyPage<K extends string, P>(
  path: string,
  load: () => Promise<Record<K, ComponentType<P>>>,
  name: K,
) {
  if (encodeURI(path) === window.location.pathname) void load().catch(() => undefined);
  return lazy(async () => ({ default: (await loadPageModule(load))[name] }));
}

const DashboardPage = lazyPage(
  '/visao-geral',
  () => import('@/features/dashboard/DashboardPage'),
  'DashboardPage',
);
const DecisionAlertsPage = lazyPage(
  '/inteligencia/alertas',
  () => import('@/features/decision/DecisionAlertsPage'),
  'DecisionAlertsPage',
);
const DecisionDashboardPage = lazyPage(
  '/inteligencia/vida',
  () => import('@/features/decision/DecisionDashboardPage'),
  'DecisionDashboardPage',
);
const DecisionDecisionsPage = lazyPage(
  '/inteligencia/decisoes',
  () => import('@/features/decision/DecisionDecisionsPage'),
  'DecisionDecisionsPage',
);
const DecisionReviewsPage = lazyPage(
  '/inteligencia/revisoes',
  () => import('@/features/decision/DecisionReviewsPage'),
  'DecisionReviewsPage',
);
const ExecutionPage = lazyPage(
  '/execucao',
  () => import('@/features/execution/ExecutionPage'),
  'ExecutionPage',
);
const GoalsPage = lazyPage('/objetivos', () => import('@/features/goals/GoalsPage'), 'GoalsPage');
const IntelligencePage = lazyPage(
  '/inteligencia',
  () => import('@/features/intelligence/IntelligencePage'),
  'IntelligencePage',
);
const PerformanceDomainsPage = lazyPage(
  '/desempenho/domínios',
  () => import('@/features/performance/PerformanceDomainsPage'),
  'PerformanceDomainsPage',
);
const PerformanceExecutionPage = lazyPage(
  '/desempenho/execução',
  () => import('@/features/performance/PerformanceExecutionPage'),
  'PerformanceExecutionPage',
);
const PerformancePage = lazyPage(
  '/desempenho',
  () => import('@/features/performance/PerformancePage'),
  'PerformancePage',
);
const PerformancePatternsPage = lazyPage(
  '/desempenho/padrões',
  () => import('@/features/performance/PerformancePatternsPage'),
  'PerformancePatternsPage',
);
const PerformanceReviewsPage = lazyPage(
  '/desempenho/revisões',
  () => import('@/features/performance/PerformanceReviewsPage'),
  'PerformanceReviewsPage',
);
const AdaptationPage = lazyPage(
  '/adaptacao',
  () => import('@/features/adaptation/AdaptationPage'),
  'AdaptationPage',
);
const FinancePage = lazyPage(
  '/financas',
  () => import('@/features/finance/FinancePage'),
  'FinancePage',
);
const HealthPage = lazyPage('/saude', () => import('@/features/life/HealthPage'), 'HealthPage');
const ImportsPage = lazyPage(
  '/importacoes',
  () => import('@/features/life/ImportsPage'),
  'ImportsPage',
);
const IntegrationPage = lazyPage(
  '/integracao',
  () => import('@/features/life/IntegrationPage'),
  'IntegrationPage',
);
const ReadingPage = lazyPage(
  '/leitura',
  () => import('@/features/life/ReadingPage'),
  'ReadingPage',
);
const TimePage = lazyPage('/tempo', () => import('@/features/life/TimePage'), 'TimePage');
const TrainingPage = lazyPage(
  '/treinamento',
  () => import('@/features/life/TrainingPage'),
  'TrainingPage',
);
const CapacityPage = lazyPage(
  '/capacidade',
  () => import('@/features/planning/CapacityPage'),
  'CapacityPage',
);
const CyclesPage = lazyPage(
  '/ciclos',
  () => import('@/features/planning/CyclesPage'),
  'CyclesPage',
);
const PlanningPage = lazyPage(
  '/planejamento',
  () => import('@/features/planning/PlanningPage'),
  'PlanningPage',
);
const ScenariosPage = lazyPage(
  '/cenarios',
  () => import('@/features/planning/ScenariosPage'),
  'ScenariosPage',
);
const StrategyPage = lazyPage(
  '/estrategia',
  () => import('@/features/planning/StrategyPage'),
  'StrategyPage',
);
const ReviewPage = lazyPage('/revisao', () => import('@/features/review/ReviewPage'), 'ReviewPage');
const ReviewYearPage = lazyPage(
  '/revisao/ano',
  () => import('@/features/habits/ReviewYearPage'),
  'ReviewYearPage',
);
const ConnectPage = lazyPage(
  '/conectar',
  () => import('@/features/connector/ConnectPage'),
  'ConnectPage',
);
const HabitsMonthPage = lazyPage(
  '/revisao/mes',
  () => import('@/features/habits/HabitsMonthPage'),
  'HabitsMonthPage',
);
const WeeklyPlanPage = lazyPage(
  '/planejamento/semana',
  () => import('@/features/weekly-plan/WeeklyPlanPage'),
  'WeeklyPlanPage',
);
const ProjectsPage = lazyPage(
  '/projetos',
  () => import('@/features/projects/ProjectsPage'),
  'ProjectsPage',
);
const StudiesPage = lazyPage(
  '/estudos',
  () => import('@/features/studies/StudiesPage'),
  'StudiesPage',
);
const TasksPage = lazyPage('/tarefas', () => import('@/features/tasks/TasksPage'), 'TasksPage');
const DailyReviewPage = lazyPage(
  '/revisao-diaria',
  () => import('@/features/today/DailyReviewPage'),
  'DailyReviewPage',
);
const TodayPage = lazyPage('/', () => import('@/features/today/TodayPage'), 'TodayPage');
const CareerPage = lazyPage(
  '/carreira',
  () => import('@/features/career/CareerPage'),
  'CareerPage',
);
const ObservationsPage = lazyPage(
  '/observacoes',
  () => import('@/features/observations/ObservationsPage'),
  'ObservationsPage',
);
const SettingsPage = lazyPage(
  '/configuracoes',
  () => import('@/features/settings/SettingsPage'),
  'SettingsPage',
);
const MapPage = lazyPage('/planejar/mapa', () => import('@/features/map/MapPage'), 'MapPage');

interface AppRoutesProps {
  account: AccountSummary;
  onSignOut: (all: boolean) => Promise<void>;
  onAccountRefresh: () => void;
}

function NotFoundPage() {
  return (
    <EmptyState
      eyebrow="404"
      title="Página não encontrada"
      description="O endereço acessado não corresponde a uma área do AEGIS. Volte para a visão geral ou use a navegação."
      action={
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm text-foreground hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ir para a visão geral
          <Icon name="arrow" size={15} />
        </Link>
      }
    />
  );
}

function PageRoutes({ account, onSignOut, onAccountRefresh }: AppRoutesProps) {
  const planned = NAVIGATION_ITEMS.filter(
    (item: NavigationItem) => item.availability !== 'available',
  );

  return (
    <Routes>
      <Route path="/" element={<TodayPage timezone={account.user.timezone} />} />
      <Route path="/hoje" element={<Navigate to="/" replace />} />
      <Route path="/planejar/mapa" element={<MapPage />} />
      {DESTINATIONS.filter((destination) => destination.hub).map((destination) => (
        <Route
          key={destination.id}
          path={destination.path}
          element={<HubPage destination={destination} />}
        />
      ))}
      <Route path="/visao-geral" element={<DashboardPage account={account} />} />
      <Route
        path="/revisao-diaria"
        element={<DailyReviewPage timezone={account.user.timezone} />}
      />
      <Route path="/carreira" element={<CareerPage account={account} />} />
      <Route path="/observacoes" element={<ObservationsPage account={account} />} />
      <Route path="/estudos" element={<StudiesPage account={account} />} />
      <Route path="/objetivos" element={<GoalsPage account={account} />} />
      <Route path="/objetivos/:id" element={<GoalsPage account={account} />} />
      <Route path="/projetos" element={<ProjectsPage account={account} />} />
      <Route path="/projetos/:id" element={<ProjectsPage account={account} />} />
      <Route path="/tarefas" element={<TasksPage account={account} />} />
      <Route path="/tarefas/:id" element={<TasksPage account={account} />} />
      <Route path="/execucao" element={<ExecutionPage account={account} />} />
      <Route path="/inteligencia" element={<IntelligencePage />} />
      <Route path="/inteligencia/vida" element={<DecisionDashboardPage />} />
      <Route path="/inteligencia/alertas" element={<DecisionAlertsPage />} />
      <Route path="/inteligencia/decisoes" element={<DecisionDecisionsPage />} />
      <Route path="/inteligencia/revisoes" element={<DecisionReviewsPage />} />
      <Route path="/desempenho" element={<PerformancePage />} />
      <Route path="/desempenho/domínios" element={<PerformanceDomainsPage />} />
      <Route path="/desempenho/execução" element={<PerformanceExecutionPage />} />
      <Route path="/desempenho/padrões" element={<PerformancePatternsPage />} />
      <Route path="/desempenho/revisões" element={<PerformanceReviewsPage />} />
      <Route path="/adaptacao" element={<AdaptationPage />} />
      <Route path="/revisao" element={<ReviewPage timezone={account.user.timezone} />} />
      <Route path="/revisao/mes" element={<HabitsMonthPage timezone={account.user.timezone} />} />
      <Route path="/revisao/ano" element={<ReviewYearPage timezone={account.user.timezone} />} />
      <Route path="/conectar" element={<ConnectPage />} />
      <Route path="/estrategia" element={<StrategyPage />} />
      <Route path="/planejamento" element={<PlanningPage />} />
      <Route path="/planejamento/semana" element={<WeeklyPlanPage />} />
      <Route path="/ciclos" element={<CyclesPage />} />
      <Route path="/capacidade" element={<CapacityPage />} />
      <Route path="/cenarios" element={<ScenariosPage />} />
      <Route path="/financas" element={<FinancePage />} />
      <Route path="/saude" element={<HealthPage />} />
      <Route path="/treinamento" element={<TrainingPage />} />
      <Route path="/leitura" element={<ReadingPage />} />
      <Route path="/conhecimento" element={<ReadingPage />} />
      <Route path="/tempo" element={<TimePage />} />
      <Route path="/importacoes" element={<ImportsPage />} />
      <Route path="/integracao" element={<IntegrationPage />} />
      <Route
        path="/configuracoes"
        element={
          <SettingsPage
            account={account}
            onSignOut={onSignOut}
            onAccountRefresh={onAccountRefresh}
          />
        }
      />
      {planned.map((item) => (
        <Route key={item.key} path={item.path} element={<PlannedPage item={item} />} />
      ))}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export function AppRoutes(props: AppRoutesProps) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary
      title="Não foi possível abrir esta tela"
      message="Confira a conexão e tente de novo. Se houver uma versão nova, ela será carregada."
      resetKey={pathname}
    >
      <Suspense fallback={<LoadingPanel label="Abrindo…" lines={6} />}>
        <PageRoutes {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
