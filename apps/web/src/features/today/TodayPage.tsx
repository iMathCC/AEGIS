import { useMemo } from 'react';
import { Link } from 'react-router';
import type { TaskDto } from '@personal-os/shared';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { formatClock, formatToday } from '@/features/dashboard/format';
import { ExecutionSignals } from '@/features/execution/ExecutionSignals';
import { ObservationQuickCapture } from '@/features/observations/ObservationQuickCapture';
import { OBSERVATION_KINDS } from '@/features/observations/kinds';
import {
  activityLabel,
  formatLocalDate,
  formatPercent,
  priorityLabel,
  progressBasisLabel,
  taskStatusLabel,
} from '@/features/projects/format';
import {
  deriveCapacityRows,
  deriveDayIndicators,
  derivePriorityItems,
  deriveTaskBuckets,
  greetingFor,
  safeInternalHref,
} from './model';
import { WeekGlance } from '@/features/weekly-plan/WeekGlance';
import { WeeklyPrioritiesView } from '@/features/weekly-plan/WeeklyPriorities';
import { useWeeklyPlan } from '@/features/weekly-plan/use-weekly-plan';
import { AttentionCard } from './AttentionCard';
import { deriveAttention, isoWeekdayOf } from './attention';
import { QuickCapture } from './QuickCapture';
import { OnboardingGuide } from './OnboardingGuide';
import { currentCycleFrom, useQuickTaskActions, useToday } from './use-today';

interface TodayPageProps {
  readonly timezone: string;
}

const ACTION_CLASS =
  'inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm text-foreground hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60';
const BUCKET_LIMIT = 5;

function stateLabel(value: number | null, state: string): string {
  if (state === 'loading') return '…';
  if (state === 'unavailable') return '—';
  return new Intl.NumberFormat('pt-BR').format(value ?? 0);
}

function isBlocked(task: TaskDto): boolean {
  return task.status === 'blocked' || task.dependencyState === 'blocked';
}

interface TaskBucketProps {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly tasks: readonly TaskDto[];
  readonly empty: string;
  readonly busy: boolean;
  readonly onStart: (task: TaskDto) => void;
  readonly onComplete: (task: TaskDto) => void;
}

function TaskBucketCard({
  id,
  title,
  hint,
  tasks,
  empty,
  busy,
  onStart,
  onComplete,
}: TaskBucketProps) {
  const visible = tasks.slice(0, BUCKET_LIMIT);
  return (
    <section aria-labelledby={id} className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id={id} className="text-sm font-semibold">
          {title}
        </h4>
        <span className="text-xs font-medium tabular-nums text-muted-foreground">
          {tasks.length}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      {tasks.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-border">
            {visible.map((task) => {
              const blocked = isBlocked(task);
              const active = task.status !== 'completed' && task.status !== 'cancelled';
              return (
                <li key={task.id} className="py-3 first:pt-0 last:pb-0">
                  <Link
                    to={`/tarefas?taskId=${encodeURIComponent(task.id)}`}
                    className="block rounded-md text-sm font-medium hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {task.title}
                  </Link>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {taskStatusLabel(task.status)} · {priorityLabel(task.priority)} ·{' '}
                    {formatLocalDate(task.dueDate)}
                    {task.projectTitle === null ? '' : ` · ${task.projectTitle}`}
                    {task.overdue ? ' · atrasada' : ''}
                    {blocked ? ' · bloqueada' : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link
                      to={`/tarefas?taskId=${encodeURIComponent(task.id)}`}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 text-xs text-foreground hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Abrir tarefa
                      <Icon name="arrow" size={14} />
                    </Link>
                    {active && !blocked && task.status === 'todo' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => onStart(task)}
                      >
                        Iniciar
                      </Button>
                    )}
                    {active && !blocked && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => onComplete(task)}
                      >
                        Concluir
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {tasks.length > visible.length && (
            <p className="mt-3 text-xs text-muted-foreground">
              Mostrando {visible.length} de {tasks.length} nesta faixa. Abra Tarefas para ver todas.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function observationKindLabel(kind: string): string {
  return OBSERVATION_KINDS.find((option) => option.value === kind)?.label ?? kind;
}

export function TodayPage({ timezone }: TodayPageProps) {
  const today = useToday(timezone);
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
  const otherPriorities = priorities.slice(1);
  const capacity = useMemo(
    () =>
      deriveCapacityRows(
        today.strategy.data?.capacity ?? null,
        today.profile.data ?? null,
        today.strategy.loading || today.profile.loading,
      ),
    [today.strategy.data, today.profile.data, today.strategy.loading, today.profile.loading],
  );
  const taskItems = useMemo(() => today.tasks.data?.items ?? [], [today.tasks.data]);
  const buckets = useMemo(
    () => deriveTaskBuckets(taskItems, today.today, timezone),
    [taskItems, today.today, timezone],
  );
  const taskListPartial =
    today.tasks.data !== null && (today.tasks.data.hasMore || today.tasks.data.truncated === true);

  const projects = today.execution.data?.projects ?? [];
  const activeProjects = projects.filter((project) => project.status === 'active');
  const goals = today.strategy.data?.availableGoals ?? [];
  const activeGoals = goals.filter((goal) => goal.status === 'active');
  const strategicGoalsById = useMemo(
    () => new Map((today.strategy.data?.strategicGoals ?? []).map((goal) => [goal.goalId, goal])),
    [today.strategy.data],
  );
  const tasksById = useMemo(
    () => new Map(taskItems.map((task) => [task.id, task.title])),
    [taskItems],
  );
  const todayObservations = today.observations.data?.items ?? [];
  const todaySessions = today.studySessions.data?.items ?? [];
  const signals = today.execution.data?.signals;
  const dailySummary =
    signals === undefined
      ? today.execution.loading
        ? 'Resumo do dia aguardando a leitura de execução.'
        : 'Resumo do dia indisponível: a leitura de execução não respondeu.'
      : `${signals.dueToday} para hoje · ${signals.overdueTasks} atrasada(s) · ${signals.blockedTasks} bloqueada(s) · ${signals.completedTasksToday} concluída(s) hoje.`;

  function startTask(task: TaskDto): void {
    void taskActions.start(task.id, task.version);
  }

  function completeTask(task: TaskDto): void {
    void taskActions.complete(task.id, task.version);
  }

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
          {formatToday(timezone, now)} · fuso {timezone}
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

      <OnboardingGuide
        hasGoals={goals.length > 0}
        hasProjects={projects.length > 0}
        hasTasks={taskItems.length > 0}
        hasActivity={(today.execution.data?.signals.completedTasksToday ?? 0) > 0}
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

      <section aria-labelledby="today-next-action-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="today-next-action-title" className="text-base font-semibold">
              Agora: próxima ação recomendada
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Sugestão explicável baseada em dados disponíveis. Você decide o que fazer; nada é
              executado automaticamente.
            </p>
          </div>
          <Link className={ACTION_CLASS} to="/inteligencia/decisoes">
            Ver decisões
          </Link>
        </div>
        {nextAction === null ? (
          <div className="mt-4 rounded-xl border border-border bg-card p-4">
            <p className="text-sm font-medium">Sem recomendação automática no momento</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Não encontrei evidência suficiente para priorizar uma ação específica. Você pode
              escolher manualmente uma tarefa, registrar uma atividade ou revisar seus objetivos.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link className={ACTION_CLASS} to="/tarefas">
                Abrir tarefas
              </Link>
              <Link className={ACTION_CLASS} to="/objetivos">
                Abrir objetivos
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-primary uppercase">
              Sugestão principal
            </p>
            <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-base font-medium">{nextAction.title}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{nextAction.source}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                {nextAction.declaredPriority !== null && (
                  <span>Declarada: {nextAction.declaredPriority}</span>
                )}
                {nextAction.calculatedScore !== null && (
                  <span>Pontuação calculada: {nextAction.calculatedScore}</span>
                )}
              </div>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {nextAction.detail}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link className={ACTION_CLASS} to={safeInternalHref(nextAction.href, '/execucao')}>
                Abrir
                <Icon name="arrow" size={15} />
              </Link>
              {nextAction.taskId !== null &&
                nextAction.version !== null &&
                nextAction.taskStatus !== 'completed' &&
                nextAction.taskStatus !== 'cancelled' && (
                  <>
                    {nextAction.taskStatus === 'todo' && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        disabled={taskActions.busy}
                        onClick={() => {
                          const p = nextAction;
                          if (p != null && p.taskId != null && p.version != null)
                            void taskActions.start(p.taskId, p.version);
                        }}
                      >
                        Iniciar
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={taskActions.busy}
                      onClick={() => {
                        const p = nextAction;
                        if (p != null && p.taskId != null && p.version != null)
                          void taskActions.complete(p.taskId, p.version);
                      }}
                    >
                      Concluir
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={taskActions.busy}
                      onClick={() => {
                        const p = nextAction;
                        if (p != null && p.taskId != null && p.version != null)
                          void taskActions.postpone(p.taskId, p.version, today.today);
                      }}
                    >
                      Adiar 1 dia
                    </Button>
                  </>
                )}
              {nextAction.taskId !== null && nextAction.version === null && (
                <span className="self-center text-[11px] text-muted-foreground">
                  Versão indisponível: use o módulo de tarefas.
                </span>
              )}
            </div>
          </div>
        )}
      </section>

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

      <section aria-labelledby="today-priorities-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="today-priorities-title" className="text-base font-semibold">
              Outras prioridades e sinais
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Itens adicionais com origem explícita. Prioridade declarada e pontuação calculada são
              campos distintos.
            </p>
          </div>
        </div>
        {otherPriorities.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {nextAction === null
              ? 'Nenhum sinal adicional no momento.'
              : 'Sem outras prioridades além da sugestão principal.'}
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {otherPriorities.map((item) => (
              <li key={item.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{item.title}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{item.source}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                    {item.declaredPriority !== null && (
                      <span>Declarada: {item.declaredPriority}</span>
                    )}
                    {item.calculatedScore !== null && (
                      <span>Pontuação calculada: {item.calculatedScore}</span>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link className={ACTION_CLASS} to={safeInternalHref(item.href, '/execucao')}>
                    Abrir
                    <Icon name="arrow" size={15} />
                  </Link>
                  {item.taskId !== null &&
                    item.version !== null &&
                    item.taskStatus !== 'completed' &&
                    item.taskStatus !== 'cancelled' && (
                      <>
                        {item.taskStatus === 'todo' && (
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            disabled={taskActions.busy}
                            onClick={() => {
                              if (item.taskId && item.version)
                                void taskActions.start(item.taskId, item.version);
                            }}
                          >
                            Iniciar
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={taskActions.busy}
                          onClick={() => {
                            if (item.taskId && item.version)
                              void taskActions.complete(item.taskId, item.version);
                          }}
                        >
                          Concluir
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={taskActions.busy}
                          onClick={() => {
                            if (item.taskId && item.version)
                              void taskActions.postpone(item.taskId, item.version, today.today);
                          }}
                        >
                          Adiar 1 dia
                        </Button>
                      </>
                    )}
                  {item.taskId !== null && item.version === null && (
                    <span className="self-center text-[11px] text-muted-foreground">
                      Versão indisponível: use o módulo de tarefas.
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="cockpit-tasks-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="cockpit-tasks-title" className="text-base font-semibold">
              Tarefas do dia e próximas
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Faixas organizadas a partir de status, dependências e prazos calculados pela API. Abra
              a tarefa para editar, registrar progresso ou concluir com confirmação.
            </p>
          </div>
          <Link className={ACTION_CLASS} to="/tarefas">
            Abrir tarefas
          </Link>
        </div>
        <div className="mt-4">
          {today.tasks.loading && today.tasks.data === null && (
            <LoadingPanel label="Carregando tarefas do dia…" lines={3} />
          )}
          {today.tasks.message !== null && (
            <ErrorPanel
              title="Tarefas indisponíveis"
              message={today.tasks.message}
              onRetry={today.tasks.reload}
            />
          )}
          {today.tasks.data !== null && taskItems.length === 0 && (
            <EmptyState
              eyebrow="Sem tarefas"
              title="Nenhuma tarefa registrada"
              description="Use a captura rápida para registrar a primeira tarefa com data local, prioridade e vínculo opcional a projeto ou objetivo."
              action={
                <Link className={ACTION_CLASS} to="/tarefas">
                  Abrir módulo de tarefas
                </Link>
              }
            />
          )}
          {today.tasks.data !== null && taskItems.length > 0 && (
            <>
              {taskListPartial && (
                <p role="status" className="mb-3 text-xs font-medium text-warning">
                  Consulta parcial: exibindo as tarefas retornadas pela API dentro do limite de
                  leitura. Refine os filtros em Tarefas para ver o restante.
                </p>
              )}
              <div className="grid gap-3 lg:grid-cols-2">
                <TaskBucketCard
                  id="bucket-due-today"
                  title="Planejadas para hoje"
                  hint="Prazo local igual à data da conta e ainda não concluídas."
                  tasks={buckets.dueToday}
                  empty="Nenhuma tarefa ativa com prazo hoje."
                  busy={taskActions.busy}
                  onStart={startTask}
                  onComplete={completeTask}
                />
                <TaskBucketCard
                  id="bucket-overdue"
                  title="Atrasadas"
                  hint="Marcadas como atrasadas pela API de tarefas."
                  tasks={buckets.overdue}
                  empty="Nenhuma tarefa atrasada no momento."
                  busy={taskActions.busy}
                  onStart={startTask}
                  onComplete={completeTask}
                />
                <TaskBucketCard
                  id="bucket-blocked"
                  title="Bloqueadas"
                  hint="Situação bloqueada ou dependência não resolvida segundo a API."
                  tasks={buckets.blocked}
                  empty="Nenhuma tarefa bloqueada."
                  busy={taskActions.busy}
                  onStart={startTask}
                  onComplete={completeTask}
                />
                <TaskBucketCard
                  id="bucket-upcoming"
                  title="Próximas"
                  hint="Tarefas ativas com prazo local posterior a hoje."
                  tasks={buckets.upcoming}
                  empty="Nenhuma tarefa futura com prazo definido."
                  busy={taskActions.busy}
                  onStart={startTask}
                  onComplete={completeTask}
                />
              </div>
            </>
          )}
        </div>
      </section>

      <section aria-labelledby="cockpit-goals-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="cockpit-goals-title" className="text-base font-semibold">
              Objetivos e projetos ativos
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Progresso vem das regras da API. Sem medição disponível aparece como sem dados, não
              como zero.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className={ACTION_CLASS} to="/objetivos">
              Objetivos
            </Link>
            <Link className={ACTION_CLASS} to="/projetos">
              Projetos
            </Link>
          </div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-4">
            <h4 className="text-sm font-semibold">Objetivos ativos ({activeGoals.length})</h4>
            {today.strategy.loading && today.strategy.data === null ? (
              <p className="mt-2 text-sm text-muted-foreground">Carregando objetivos…</p>
            ) : activeGoals.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {today.strategy.data === null
                  ? 'Leitura de objetivos indisponível; nenhum objetivo foi presumido.'
                  : 'Nenhum objetivo ativo retornado pelo planejamento.'}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {activeGoals.slice(0, 5).map((goal) => {
                  const strategic = strategicGoalsById.get(goal.id);
                  return (
                    <li key={goal.id} className="py-2 first:pt-0 last:pb-0">
                      <p className="text-sm font-medium">{goal.title}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        progresso {formatPercent(strategic?.progressPercent ?? null)} · prioridade{' '}
                        {goal.priority}
                        {strategic?.targetDate == null
                          ? ''
                          : ` · prazo ${formatLocalDate(strategic.targetDate)}`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
            {activeGoals.length > 5 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Mostrando 5 de {activeGoals.length}. Abra Objetivos para ver todos.
              </p>
            )}
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <h4 className="text-sm font-semibold">Projetos ativos ({activeProjects.length})</h4>
            {today.execution.loading && today.execution.data === null ? (
              <p className="mt-2 text-sm text-muted-foreground">Carregando projetos…</p>
            ) : activeProjects.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {today.execution.data === null
                  ? 'Leitura de execução indisponível; nenhum projeto foi presumido.'
                  : 'Nenhum projeto com situação ativa retornado pela execução.'}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {activeProjects.slice(0, 5).map((project) => (
                  <li key={project.id} className="py-2 first:pt-0 last:pb-0">
                    <p className="text-sm font-medium">{project.title}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      progresso {formatPercent(project.progress.percent)} ·{' '}
                      {progressBasisLabel(project.progress.basis)} ·{' '}
                      {activityLabel(project.activityState)}
                      {project.daysSinceActivity === null
                        ? ''
                        : ` · ${project.daysSinceActivity} dia(s) sem atividade`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {activeProjects.length > 5 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Mostrando 5 de {activeProjects.length}. Abra Projetos para ver todos.
              </p>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="today-planning-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="today-planning-title" className="text-base font-semibold">
              Planejamento e capacidade
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Ciclo ativo, capacidade declarada e estimativas registradas. Ainda não há agenda de
              compromissos; conflitos só aparecem quando a API os deriva.
            </p>
          </div>
          <Link className={ACTION_CLASS} to="/planejamento">
            Abrir planejamento
          </Link>
        </div>
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <h4 className="text-sm font-semibold">Ciclo ativo</h4>
            {cycle === null ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {today.strategy.data === null
                  ? 'Leitura de planejamento indisponível; nenhum ciclo foi presumido.'
                  : 'Nenhum ciclo ativo retornado pelo planejamento.'}
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm font-medium">{cycle.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatLocalDate(cycle.startDate)} a {formatLocalDate(cycle.endDate)} · situação{' '}
                  {cycle.status}
                  {cycle.theme === null ? '' : ` · ${cycle.theme}`}
                </p>
                {cycle.expectedResults.length > 0 && (
                  <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-muted-foreground">
                    {cycle.expectedResults.slice(0, 3).map((result) => (
                      <li key={result}>{result}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold">Capacidade da semana</h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  Declarado pelo usuário versus compromisso derivado de estimativas. Nenhum horário
                  foi agendado automaticamente.
                </p>
              </div>
              <Link className={ACTION_CLASS} to="/capacidade">
                Configurar capacidade
              </Link>
            </div>
            <div className="mt-3">
              {capacity.limitation !== null ? (
                <p className="text-sm text-muted-foreground">{capacity.limitation}</p>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {capacity.rows.map((row) => (
                    <li
                      key={row.label}
                      className="rounded-lg border border-border bg-background p-3"
                    >
                      <p className="text-xs text-muted-foreground">{row.label}</p>
                      <p className="mt-1 text-base font-semibold tabular-nums">{row.value}</p>
                      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                        {row.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {capacity.warnings.length > 0 && (
                <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-muted-foreground">
                  {capacity.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="today-execution-title">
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
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold">
                  Observações registradas hoje ({todayObservations.length})
                </h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  Últimos registros ativos de hoje retornados pela API de observações.
                </p>
              </div>
              <Link className={ACTION_CLASS} to="/observacoes">
                Abrir histórico
              </Link>
            </div>
            {today.observations.loading && today.observations.data === null && (
              <p className="mt-3 text-sm text-muted-foreground">Carregando observações…</p>
            )}
            {today.observations.message !== null && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {today.observations.message}
              </p>
            )}
            {today.observations.data !== null && todayObservations.length === 0 && (
              <p className="mt-3 text-sm text-muted-foreground">
                Nenhuma observação registrada hoje. O vazio é exibido como ausência, não como zero
                de atividade.
              </p>
            )}
            {todayObservations.length > 0 && (
              <ul className="mt-3 divide-y divide-border">
                {todayObservations.map((observation) => {
                  const relatedTitle =
                    observation.relatedTaskId === null
                      ? null
                      : (tasksById.get(observation.relatedTaskId) ?? null);
                  return (
                    <li key={observation.id} className="py-2">
                      <p className="text-sm font-medium">{observation.title}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {observationKindLabel(observation.kind)} · {observation.localDate}
                        {relatedTitle === null ? '' : ` · tarefa: ${relatedTitle}`}
                        {observation.content === null ? '' : ` · ${observation.content}`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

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
