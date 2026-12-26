import { useMemo } from 'react';
import { Link } from 'react-router';
import {
  activityLabel,
  formatLocalDate,
  formatPercent,
  progressBasisLabel,
} from '@/features/projects/format';
import { ACTION_CLASS } from './styles';
import type { TodayController } from './use-today';

export function ActiveGoalsSection({ today }: { readonly today: TodayController }) {
  const projects = today.execution.data?.projects ?? [];
  const activeProjects = projects.filter((project) => project.status === 'active');
  const activeGoals = (today.strategy.data?.availableGoals ?? []).filter(
    (goal) => goal.status === 'active',
  );
  const strategicGoalsById = useMemo(
    () => new Map((today.strategy.data?.strategicGoals ?? []).map((goal) => [goal.goalId, goal])),
    [today.strategy.data],
  );
  return (
    <section aria-labelledby="cockpit-goals-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id="cockpit-goals-title" className="text-base font-semibold">
            Objetivos e projetos ativos
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Progresso vem das regras da API. Sem medição disponível aparece como sem dados, não como
            zero.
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
  );
}
