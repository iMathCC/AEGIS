import { Link } from 'react-router';
import type { WeeklyPlanDto } from '@personal-os/shared';

/** "Semana em um olhar": progresso das prioridades e capacidade usada × disponível. */
export function WeekGlance({ data }: { data: WeeklyPlanDto }) {
  const { progress, capacity } = data;
  const valid = progress.planned - progress.cancelled - progress.removed;
  const percent = valid > 0 ? Math.round((progress.completed / valid) * 100) : 0;
  const hasCapacity = capacity.weeklyMinutes !== null && capacity.weeklyMinutes > 0;
  const usedPercent = hasCapacity
    ? Math.min(100, Math.round((capacity.plannedMinutes / (capacity.weeklyMinutes ?? 1)) * 100))
    : 0;

  return (
    <section aria-labelledby="week-glance-title" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="week-glance-title" className="text-base font-semibold">
          Semana em um olhar
        </h3>
        <Link
          to="/planejamento/semana"
          className="inline-flex min-h-11 items-center text-sm text-primary hover:underline"
        >
          {data.plan === null ? 'Planejar a semana' : 'Abrir semana'}
        </Link>
      </div>
      {data.plan === null ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Sem plano para {data.weekStart} a {data.weekEnd}.
        </p>
      ) : (
        <div className="mt-3 space-y-4">
          <div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                Prioridades: {progress.completed} de {valid} concluídas
              </span>
              <span>{percent}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Prioridades da semana concluídas"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="mt-1 h-2 overflow-hidden rounded-full bg-secondary"
            >
              <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                Capacidade:{' '}
                {hasCapacity
                  ? `${capacity.plannedMinutes} de ${capacity.weeklyMinutes} min`
                  : `${capacity.plannedMinutes} min planejados (capacidade não informada)`}
              </span>
              {hasCapacity ? <span>{usedPercent}%</span> : null}
            </div>
            {hasCapacity ? (
              <div
                role="progressbar"
                aria-label="Capacidade semanal usada"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={usedPercent}
                className="mt-1 h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className={`h-full ${capacity.status === 'over' ? 'bg-destructive' : 'bg-primary'}`}
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
            ) : null}
            {capacity.unestimatedCount > 0 ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {capacity.unestimatedCount} sem estimativa: o total pode estar subestimado.
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
