import { useMemo } from 'react';
import { Link } from 'react-router';
import { formatLocalDate } from '@/features/projects/format';
import { deriveCapacityRows } from './model';
import { ACTION_CLASS } from './styles';
import { currentCycleFrom, type TodayController } from './use-today';

export function PlanningSection({ today }: { readonly today: TodayController }) {
  const cycle = currentCycleFrom(today.strategy.data);
  const capacity = useMemo(
    () =>
      deriveCapacityRows(
        today.strategy.data?.capacity ?? null,
        today.profile.data ?? null,
        today.strategy.loading || today.profile.loading,
      ),
    [today.strategy.data, today.profile.data, today.strategy.loading, today.profile.loading],
  );
  return (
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
            {today.profile.message !== null ? (
              <p role="alert" className="text-sm text-destructive">
                Perfil de capacidade indisponível. {today.profile.message}{' '}
                <button type="button" className="min-h-11 underline" onClick={today.profile.reload}>
                  Tentar novamente
                </button>
              </p>
            ) : capacity.limitation !== null ? (
              <p className="text-sm text-muted-foreground">{capacity.limitation}</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {capacity.rows.map((row) => (
                  <li key={row.label} className="rounded-lg border border-border bg-background p-3">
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
  );
}
