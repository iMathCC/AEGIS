import { useMemo } from 'react';
import { Link } from 'react-router';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { formatClock, formatDay } from '@/features/dashboard/format';
import { ExecutionSignals } from '@/features/execution/ExecutionSignals';
import { ObservationQuickCapture } from '@/features/observations/ObservationQuickCapture';
import { deriveDayIndicators, derivePriorityItems, deriveTaskBuckets, greetingFor } from './model';
import { useNearViewport } from '@/lib/use-near-viewport';
import { WeekGlance } from '@/features/weekly-plan/WeekGlance';
import { WeeklyPrioritiesView } from '@/features/weekly-plan/WeeklyPriorities';
import { useWeeklyPlan } from '@/features/weekly-plan/use-weekly-plan';
import { ActiveGoalsSection } from './ActiveGoalsSection';
import { AttentionCard } from './AttentionCard';
import { DayTasksSection } from './DayTasksSection';
import { NextActionSection, OtherPriorities } from './PrioritySections';
import { ACTION_CLASS } from './styles';
import { deriveAttention, isoWeekdayOf } from './attention';
import { HabitsToday } from '@/features/habits/HabitsToday';
import { LifeToday } from './LifeToday';
import { QuickCapture } from './QuickCapture';
import { OnboardingGuide } from './OnboardingGuide';
import { PlanningSection } from './PlanningSection';
import { TodayObservations } from './TodayObservations';
import { currentCycleFrom, useQuickTaskActions, useToday } from './use-today';

interface TodayPageProps {
  readonly timezone: string;
}

function stateLabel(value: number | null, state: string): string {
  if (state === 'loading') return '…';
  if (state === 'unavailable') return '—';
  return new Intl.NumberFormat('pt-BR').format(value ?? 0);
}

export function TodayPage({ timezone }: TodayPageProps) {
  const [planningRef, planningNear] = useNearViewport<HTMLDivElement>();
  const [executionRef, executionNear] = useNearViewport<HTMLElement>();
  const [captureRef, captureNear] = useNearViewport<HTMLDivElement>();
  const today = useToday(timezone, {
    planning: planningNear,
    execution: executionNear,
    capture: captureNear,
  });
  const taskActions = useQuickTaskActions(today.reload);
  const now = useMemo(() => new Date(), []);
  const cycle = currentCycleFrom(today.strategy.data);
  const weekly = useWeeklyPlan();
  const attention = useMemo(
    () =>
      deriveAttention({
        signals: today.execution.data?.signals ?? null,
        weeklyPlan: weekly.data,
        stalledProjects: (today.execution.data?.projects ?? []).filter(
          (project) => project.activityState === 'stalled',
        ).length,
        isoWeekday: isoWeekdayOf(today.today),
      }),
    [today.execution.data, weekly.data, today.today],
  );
  const attentionReady = today.execution.data !== null && weekly.status !== 'loading';

  const indicators = useMemo(
    () =>
      deriveDayIndicators({
        execution: today.execution.data,
        executionLoading: today.execution.loading,
        capacity: today.strategy.data?.capacity ?? null,
        capacityLoading: today.strategy.loading,
        alertCount: today.alerts.page.items.length,
        alertsLoading: today.alerts.loading,
      }),
    [
      today.execution.data,
      today.execution.loading,
      today.strategy.data,
      today.strategy.loading,
      today.alerts.page.items.length,
      today.alerts.loading,
    ],
  );
  const priorities = useMemo(
    () =>
      derivePriorityItems({
        execution: today.execution.data,
        tasks: today.tasks.data?.items ?? [],
        nextActions: today.nextActions.page.items,
        alerts: today.alerts.page.items,
        intelligence: today.intelligence.data,
      }),
    [
      today.execution.data,
      today.tasks.data,
      today.nextActions.page.items,
      today.alerts.page.items,
      today.intelligence.data,
    ],
  );
  const nextAction = priorities[0] ?? null;
  const taskItems = useMemo(() => today.tasks.data?.items ?? [], [today.tasks.data]);
  const buckets = useMemo(
    () => deriveTaskBuckets(taskItems, today.today, timezone),
    [taskItems, today.today, timezone],
  );
  const taskListPartial =
    today.tasks.data !== null && (today.tasks.data.hasMore || today.tasks.data.truncated === true);
  const projects = today.execution.data?.projects ?? [];
  const goals = today.strategy.data?.availableGoals ?? [];
  const todaySessions = today.studySessions.data?.items ?? [];
  const signals = today.execution.data?.signals;
  const dailySummary =
    signals === undefined
      ? today.execution.loading
        ? 'Resumo do dia aguardando a leitura de execução.'
        : 'Resumo do dia indisponível: a leitura de execução não respondeu.'
      : `${signals.dueToday} para hoje · ${signals.overdueTasks} atrasada(s) · ${signals.blockedTasks} bloqueada(s) · ${signals.completedTasksToday} concluída(s) hoje.`;

  return (
    <div className="space-y-8">
      <section aria-labelledby="today-title">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">
          Cockpit pessoal · centro de operação diário
        </p>
        <h2 id="today-title" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          {greetingFor(timezone, now)}.
        </h2>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Icon name="clock" size={15} />
          {formatDay(today.today)} · fuso {timezone}
        </p>
        {cycle !== null && (
          <p className="mt-2 text-sm text-muted-foreground">
            Ciclo ativo: <span className="text-foreground">{cycle.name}</span> · {cycle.startDate} a{' '}
            {cycle.endDate}
            {cycle.theme === null ? '' : ` · ${cycle.theme}`}
          </p>
        )}
        <p className="mt-2 text-sm text-foreground/90" role="status">
          {dailySummary}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {today.updatedAt === null
            ? 'Atualização: aguardando resposta das fontes.'
            : `Dados atualizados às ${formatClock(today.updatedAt, timezone)} (fuso da conta).`}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={today.reload}>
            <Icon name="refresh" size={16} />
            Atualizar
          </Button>
          <Link className={ACTION_CLASS} to="/revisao-diaria">
            Encerrar o dia
            <Icon name="arrow" size={15} />
          </Link>
        </div>
      </section>

      <HabitsToday today={today.today} />

      <OnboardingGuide
        hasGoals={goals.length > 0}
        hasTasks={taskItems.length > 0}
        hasWeeklyPlan={weekly.data?.plan != null}
      />

      {today.strategy.message !== null && (
        <ErrorPanel
          title="Capacidade e ciclo"
          message={today.strategy.message}
          onRetry={today.strategy.reload}
        />
      )}
      {today.alerts.message !== null && (
        <ErrorPanel title="Alertas" message={today.alerts.message} onRetry={today.alerts.reload} />
      )}
      {today.intelligence.message !== null && (
        <ErrorPanel
          title="Inteligência"
          message={today.intelligence.message}
          onRetry={today.intelligence.reload}
        />
      )}

      <div aria-live="polite">
        {taskActions.message !== null && (
          <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
            {taskActions.message}
          </p>
        )}
        {taskActions.error !== null && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
          >
            {taskActions.error}
          </p>
        )}
      </div>

      <section aria-labelledby="day-indicators-title">
        <h3 id="day-indicators-title" className="text-base font-semibold">
          Visão geral do dia
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Indicadores sobre registros reais. Ausência de dado nunca aparece como zero.
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {indicators.map((indicator) => (
            <li key={indicator.id} className="rounded-lg border border-border bg-card p-3">
              <span className="block text-xs text-muted-foreground">{indicator.label}</span>
              <span className="mt-1 block text-lg font-semibold tabular-nums">
                {stateLabel(indicator.value, indicator.state)}
              </span>
              <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
                {indicator.hint}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <NextActionSection nextAction={nextAction} actions={taskActions} today={today.today} />

      <AttentionCard items={attention} ready={attentionReady} />

      {weekly.data !== null ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <WeeklyPrioritiesView data={weekly.data} />
          <WeekGlance data={weekly.data} />
        </div>
      ) : weekly.status === 'error' ? (
        <p role="alert" className="text-sm text-destructive">
          Semana indisponível. {weekly.error}{' '}
          <button type="button" className="underline" onClick={weekly.reload}>
            Tentar novamente
          </button>
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando a semana…
        </p>
      )}

      <OtherPriorities
        items={priorities.slice(1)}
        hasNextAction={nextAction !== null}
        actions={taskActions}
        today={today.today}
      />

      <DayTasksSection
        tasks={today.tasks}
        buckets={buckets}
        partial={taskListPartial}
        actions={taskActions}
      />

      <ActiveGoalsSection today={today} />

      <div ref={planningRef}>
        <PlanningSection today={today} />
      </div>

      <section ref={executionRef} aria-labelledby="today-execution-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="today-execution-title" className="text-base font-semibold">
              Execução e resultado de hoje
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Fatos de tarefas, sessões e sinais calculados pela API. Estimativa não é tempo
              trabalhado; o Cockpit não recalcula minutos planejados versus realizados.
            </p>
          </div>
          <Link className={ACTION_CLASS} to="/execucao">
            Abrir execução
          </Link>
        </div>
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-border bg-card p-4">
            {today.execution.loading && today.execution.data === null ? (
              <LoadingPanel label="Carregando sinais de execução…" lines={3} />
            ) : today.execution.data === null ? (
              <EmptyState
                eyebrow="Indisponível"
                title="Sinais de execução indisponíveis"
                description="A consulta de execução não respondeu. Nenhum sinal foi assumido."
              />
            ) : (
              <ExecutionSignals data={today.execution.data} compact />
            )}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-4">
              <h4 className="text-sm font-semibold">
                Tarefas concluídas hoje ({buckets.completedToday.length})
              </h4>
              <p className="mt-1 text-xs text-muted-foreground">
                Conclusões com data local de hoje na consulta de tarefas
                {taskListPartial ? ' (lista parcial)' : ''}.
              </p>
              {today.tasks.data === null ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Lista de tarefas indisponível nesta consulta.
                </p>
              ) : buckets.completedToday.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Nenhuma tarefa aparece como concluída hoje.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-border">
                  {buckets.completedToday.slice(0, 5).map((task) => (
                    <li key={task.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span className="text-sm">{task.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {task.completedAt === null
                          ? 'sem horário'
                          : formatClock(task.completedAt, timezone)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <h4 className="text-sm font-semibold">
                Sessões de estudo de hoje ({todaySessions.length})
              </h4>
              <p className="mt-1 text-xs text-muted-foreground">
                Sessões registradas no módulo de estudos com data local de hoje.
              </p>
              {today.studySessions.loading && today.studySessions.data === null && (
                <p className="mt-2 text-sm text-muted-foreground">Carregando sessões…</p>
              )}
              {today.studySessions.message !== null && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {today.studySessions.message}
                </p>
              )}
              {today.studySessions.data !== null && todaySessions.length === 0 && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Nenhuma sessão de estudo registrada hoje.
                </p>
              )}
              {todaySessions.length > 0 && (
                <ul className="mt-2 divide-y divide-border">
                  {todaySessions.slice(0, 5).map((session) => (
                    <li key={session.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span className="text-sm">{session.topic}</span>
                      <span className="text-xs text-muted-foreground">
                        {session.durationMinutes} min · {formatClock(session.startedAt, timezone)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="today-capture-title">
        <h3 id="today-capture-title" className="text-base font-semibold">
          Captura rápida
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Reutiliza os contratos existentes de tarefas, estudos e observações. Proveniência,
          timezone, validação, idempotência e auditoria permanecem na API.
        </p>
        <div className="mt-4 space-y-5">
          <QuickCapture
            today={today.today}
            timezone={timezone}
            projects={projects}
            goals={goals}
            onCreated={today.reload}
          />
          <div>
            <h4 className="text-sm font-semibold">Observação ou informação relevante</h4>
            <p className="mt-1 text-xs text-muted-foreground">
              Registre um fato, resultado ou inferência de hoje e vincule opcionalmente a uma
              tarefa. O registro aparece no histórico completo de Observações.
            </p>
            <div className="mt-3">
              <ObservationQuickCapture
                today={today.today}
                timezone={timezone}
                tasks={taskItems}
                onCreated={today.reload}
              />
            </div>
          </div>
          <div ref={captureRef}>
            <TodayObservations observations={today.observations} tasks={taskItems} />
          </div>
        </div>
      </section>

      <LifeToday />

      <section aria-labelledby="today-context-title">
        <h3 id="today-context-title" className="text-base font-semibold">
          Contexto e histórico
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link className={ACTION_CLASS} to="/revisao">
            Revisão semanal
          </Link>
          <Link className={ACTION_CLASS} to="/planejamento">
            Planejamento
          </Link>
          <Link className={ACTION_CLASS} to="/inteligencia/alertas">
            Alertas de decisão
          </Link>
          <Link className={ACTION_CLASS} to="/tarefas">
            Todas as tarefas
          </Link>
        </div>
      </section>
    </div>
  );
}
