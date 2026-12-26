import { Link } from 'react-router';
import type { TaskDto } from '@personal-os/shared';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { formatLocalDate, priorityLabel, taskStatusLabel } from '@/features/projects/format';
import type { TaskBuckets } from './model';
import { ACTION_CLASS } from './styles';
import type { QuickTaskActionsController, TodayController } from './use-today';

const BUCKET_LIMIT = 5;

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

interface DayTasksSectionProps {
  readonly tasks: TodayController['tasks'];
  readonly buckets: TaskBuckets;
  readonly partial: boolean;
  readonly actions: QuickTaskActionsController;
}

export function DayTasksSection({ tasks, buckets, partial, actions }: DayTasksSectionProps) {
  const taskCount = tasks.data?.items.length ?? 0;

  function startTask(task: TaskDto): void {
    void actions.start(task.id, task.version);
  }

  function completeTask(task: TaskDto): void {
    void actions.complete(task.id, task.version);
  }

  return (
    <section aria-labelledby="cockpit-tasks-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id="cockpit-tasks-title" className="text-base font-semibold">
            Tarefas do dia e próximas
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Faixas organizadas a partir de status, dependências e prazos calculados pela API. Abra a
            tarefa para editar, registrar progresso ou concluir com confirmação.
          </p>
        </div>
        <Link className={ACTION_CLASS} to="/tarefas">
          Abrir tarefas
        </Link>
      </div>
      <div className="mt-4">
        {tasks.loading && tasks.data === null && (
          <LoadingPanel label="Carregando tarefas do dia…" lines={3} />
        )}
        {tasks.message !== null && (
          <ErrorPanel
            title="Tarefas indisponíveis"
            message={tasks.message}
            onRetry={tasks.reload}
          />
        )}
        {tasks.data !== null && taskCount === 0 && (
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
        {tasks.data !== null && taskCount > 0 && (
          <>
            {partial && (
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
                busy={actions.busy}
                onStart={startTask}
                onComplete={completeTask}
              />
              <TaskBucketCard
                id="bucket-overdue"
                title="Atrasadas"
                hint="Marcadas como atrasadas pela API de tarefas."
                tasks={buckets.overdue}
                empty="Nenhuma tarefa atrasada no momento."
                busy={actions.busy}
                onStart={startTask}
                onComplete={completeTask}
              />
              <TaskBucketCard
                id="bucket-blocked"
                title="Bloqueadas"
                hint="Situação bloqueada ou dependência não resolvida segundo a API."
                tasks={buckets.blocked}
                empty="Nenhuma tarefa bloqueada."
                busy={actions.busy}
                onStart={startTask}
                onComplete={completeTask}
              />
              <TaskBucketCard
                id="bucket-upcoming"
                title="Próximas"
                hint="Tarefas ativas com prazo local posterior a hoje."
                tasks={buckets.upcoming}
                empty="Nenhuma tarefa futura com prazo definido."
                busy={actions.busy}
                onStart={startTask}
                onComplete={completeTask}
              />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
