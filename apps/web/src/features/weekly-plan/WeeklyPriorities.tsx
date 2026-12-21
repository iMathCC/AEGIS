import { Link } from 'react-router';
import type { WeeklyPlanDto } from '@personal-os/shared';
import { STATE_LABELS } from './draft';
import { useWeeklyPlan } from './use-weekly-plan';

/** Cartão compacto (Cockpit e Revisão): prioridades da semana e progresso real. */
export function WeeklyPriorities({
  weekStart,
  showLink = true,
}: {
  weekStart?: string;
  showLink?: boolean;
}) {
  const state = useWeeklyPlan(weekStart);
  if (state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando prioridades da semana…
      </p>
    );
  }
  if (state.status === 'error' || state.data === null) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Prioridades da semana indisponíveis. {state.error}{' '}
        <button type="button" className="underline" onClick={state.reload}>
          Tentar novamente
        </button>
      </p>
    );
  }
  return <WeeklyPrioritiesView data={state.data} showLink={showLink} />;
}

export function WeeklyPrioritiesView({
  data,
  showLink = true,
}: {
  data: WeeklyPlanDto;
  showLink?: boolean;
}) {
  const { progress } = data;
  return (
    <section aria-labelledby="weekly-priorities-title" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="weekly-priorities-title" className="text-base font-semibold">
          Prioridades da semana
        </h3>
        {showLink ? (
          <Link
            to="/planejamento/semana"
            className="inline-flex min-h-11 items-center text-sm text-primary hover:underline"
          >
            {data.plan === null ? 'Planejar a semana' : 'Ajustar plano'}
          </Link>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {data.weekStart} a {data.weekEnd}
      </p>
      {data.plan === null ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {showLink
            ? 'Nenhum plano para esta semana. Escolha de 1 a 5 prioridades para acompanhar aqui.'
            : 'Nenhum plano foi registrado para esta semana; não há comparação planejado × executado.'}
        </p>
      ) : (
        <>
          {data.plan.intention ? (
            <p className="mt-3 text-sm italic">{data.plan.intention}</p>
          ) : null}
          <ol className="mt-3 space-y-2">
            {data.items.map((item) => (
              <li key={item.taskId} className="flex items-center justify-between gap-3 text-sm">
                <span className={item.state === 'completed' ? 'line-through opacity-70' : ''}>
                  {item.position}. {item.title}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {STATE_LABELS[item.state] ?? item.state}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">
            {progress.completed} de {progress.planned} concluídas
            {progress.completionRate === null
              ? ' · sem base para taxa'
              : ` · ${Math.round(progress.completionRate * 100)}% das válidas`}
            {progress.cancelled + progress.removed > 0
              ? ` · ${progress.cancelled + progress.removed} cancelada(s)/removida(s)`
              : ''}
          </p>
        </>
      )}
    </section>
  );
}
