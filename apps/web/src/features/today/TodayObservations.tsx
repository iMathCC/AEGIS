import { useMemo } from 'react';
import { Link } from 'react-router';
import type { TaskDto } from '@personal-os/shared';
import { OBSERVATION_KINDS } from '@/features/observations/kinds';
import { ACTION_CLASS } from './styles';
import type { TodayController } from './use-today';

function observationKindLabel(kind: string): string {
  return OBSERVATION_KINDS.find((option) => option.value === kind)?.label ?? kind;
}

interface TodayObservationsProps {
  readonly observations: TodayController['observations'];
  readonly tasks: readonly TaskDto[];
}

export function TodayObservations({ observations, tasks }: TodayObservationsProps) {
  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task.title])), [tasks]);
  const todayObservations = observations.data?.items ?? [];
  return (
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
      {observations.loading && observations.data === null && (
        <p className="mt-3 min-h-15 text-sm text-muted-foreground">Carregando observações…</p>
      )}
      {observations.message !== null && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {observations.message}
        </p>
      )}
      {observations.data !== null && todayObservations.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Nenhuma observação registrada hoje. O vazio é exibido como ausência, não como zero de
          atividade.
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
  );
}
