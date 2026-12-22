import { Link } from 'react-router';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { PageHeader } from '@/features/planning/ui';
import {
  buildLifeMap,
  type GoalNode,
  type MapTask,
  type ProjectNode,
  type TreeCount,
} from './tree';
import { useMap } from './use-map';

const LINK =
  'inline-flex min-h-11 items-center text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring';

function Count({ count }: { count: TreeCount }) {
  return (
    <span className="shrink-0 text-xs text-muted-foreground">
      {count.total === 0 ? 'sem tarefas' : `${count.done}/${count.total} concluídas`}
    </span>
  );
}

function TaskRow({ task }: { task: MapTask }) {
  return (
    <li className="flex items-center justify-between gap-3 py-1 text-sm">
      <Link
        to={`/tarefas?taskId=${encodeURIComponent(task.id)}`}
        className={`${LINK} min-w-0 truncate ${task.status === 'completed' ? 'line-through opacity-70' : ''}`}
      >
        {task.title}
      </Link>
    </li>
  );
}

function ProjectBlock({ node }: { node: ProjectNode }) {
  return (
    <li className="rounded-lg border border-border bg-background/50 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{node.project.title}</span>
        <Count count={node.count} />
      </div>
      {node.tasks.length > 0 ? (
        <ul className="mt-1 ml-3 border-l border-border pl-3">
          {node.tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function GoalBlock({ node }: { node: GoalNode }) {
  const empty = node.projects.length === 0 && node.tasks.length === 0;
  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{node.goal.title}</p>
          <p className="text-xs text-muted-foreground">{node.goal.areaName}</p>
        </div>
        <Count count={node.count} />
      </div>
      {empty ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Nenhum projeto ou tarefa ligado a esta meta.{' '}
          <Link className="text-primary underline" to={`/projetos?goalId=${node.goal.id}`}>
            Criar projeto
          </Link>
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {node.projects.map((project) => (
            <ProjectBlock key={project.project.id} node={project} />
          ))}
          {node.tasks.length > 0 ? (
            <li className="rounded-lg border border-dashed border-border px-3 py-2">
              <p className="text-xs text-muted-foreground">Tarefas ligadas direto à meta</p>
              <ul className="mt-1">
                {node.tasks.map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
              </ul>
            </li>
          ) : null}
        </ul>
      )}
    </li>
  );
}

/** Meta → projeto → tarefa, com o que está sem vínculo sempre à vista. */
export function MapPage() {
  const state = useMap();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Planejar"
        title="Mapa: meta → projeto → tarefa"
        description="Como o seu trabalho se liga ao que importa. Itens sem vínculo aparecem no fim, para você decidir onde encaixá-los."
      />
      {state.status === 'loading' ? <LoadingPanel label="Montando o mapa…" /> : null}
      {state.status === 'error' ? (
        <ErrorPanel
          title="Não foi possível montar o mapa"
          message="As listas de metas, projetos ou tarefas não responderam."
          onRetry={state.reload}
        />
      ) : null}
      {state.status === 'ready' && state.data !== null
        ? (() => {
            const map = buildLifeMap(state.data.goals, state.data.projects, state.data.tasks);
            const nothing =
              map.goals.length === 0 &&
              map.looseProjects.length === 0 &&
              map.looseTasks.length === 0;
            if (nothing) {
              return (
                <EmptyState
                  eyebrow="Mapa"
                  title="Ainda não há nada para mapear"
                  description="Crie uma meta, um projeto ligado a ela e uma tarefa para ver a árvore."
                  action={
                    <Link className={LINK} to="/objetivos">
                      Criar uma meta
                    </Link>
                  }
                />
              );
            }
            return (
              <>
                {state.data.partial ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    Mostrando até 200 itens de cada lista: o mapa pode estar incompleto.
                  </p>
                ) : null}
                <ul className="space-y-3">
                  {map.goals.map((goal) => (
                    <GoalBlock key={goal.goal.id} node={goal} />
                  ))}
                </ul>
                {map.looseProjects.length > 0 ? (
                  <section aria-labelledby="map-loose-projects">
                    <h3 id="map-loose-projects" className="text-base font-semibold">
                      Projetos sem meta ({map.looseProjects.length})
                    </h3>
                    <ul className="mt-3 space-y-2">
                      {map.looseProjects.map((project) => (
                        <ProjectBlock key={project.project.id} node={project} />
                      ))}
                    </ul>
                  </section>
                ) : null}
                {map.looseTasks.length > 0 ? (
                  <section aria-labelledby="map-loose-tasks">
                    <h3 id="map-loose-tasks" className="text-base font-semibold">
                      Tarefas sem projeto nem meta ({map.looseTasks.length})
                    </h3>
                    <ul className="mt-3 rounded-xl border border-border bg-card px-4 py-2">
                      {map.looseTasks.map((task) => (
                        <TaskRow key={task.id} task={task} />
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            );
          })()
        : null}
    </div>
  );
}
