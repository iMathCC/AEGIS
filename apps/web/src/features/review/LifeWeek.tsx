import { Link } from 'react-router';
import { LoadingPanel } from '@/components/states';
import { formatCents, formatMinutes, useLifeResource } from '@/features/life/shared-helpers';
import { ALL_TIME, loadAllRecords } from '@/features/life/load-all';
import { shift } from '@/features/insights/insights';
import { financeBudgetsApi, lifeApi } from '@/lib/api';
import { buildLifeWeek, type FinanceWeekInput } from './life-week';

const toFinance = (s: {
  incomeCents: number;
  expenseCents: number;
  coverage: { observationCount: number };
}): FinanceWeekInput => ({
  incomeCents: s.incomeCents,
  expenseCents: s.expenseCents,
  records: s.coverage.observationCount,
});

/** Falha de uma fonte não derruba as demais: ela aparece como indisponível. */
const settle = async <T,>(promise: Promise<T>): Promise<T | null> => {
  try {
    return await promise;
  } catch {
    return null;
  }
};

export function LifeWeek({ weekStart }: { readonly weekStart: string }) {
  const weekEnd = shift(weekStart, 6);
  const previousStart = shift(weekStart, -7);
  const state = useLifeResource(
    async (signal) => {
      const [fin, finPrev, budgets, sessions, observations, metrics] = await Promise.all([
        settle(lifeApi.financeSummary({ from: weekStart, to: weekEnd }, signal)),
        settle(lifeApi.financeSummary({ from: previousStart, to: shift(weekStart, -1) }, signal)),
        settle(financeBudgetsApi.get(weekEnd.slice(0, 7), signal)),
        settle(loadAllRecords('training_sessions', { from: previousStart, to: weekEnd }, signal)),
        settle(loadAllRecords('health_observations', { from: weekStart, to: weekEnd }, signal)),
        settle(loadAllRecords('health_metrics', ALL_TIME, signal)),
      ]);
      return { fin, finPrev, budgets, sessions, observations, metrics };
    },
    [weekStart],
  );

  if (state.data === null) {
    return state.status === 'loading' ? (
      <LoadingPanel label="Carregando as áreas da vida da semana…" fill />
    ) : null;
  }
  const { fin, finPrev, budgets, sessions, observations, metrics } = state.data;
  const keyById = new Map((metrics ?? []).map((m) => [m.id, m.key]));
  const facts = buildLifeWeek({
    weekStart,
    financeCurrent: fin === null ? { incomeCents: 0, expenseCents: 0, records: 0 } : toFinance(fin),
    financePrevious:
      finPrev === null ? { incomeCents: 0, expenseCents: 0, records: 0 } : toFinance(finPrev),
    budgets: budgets?.budgets ?? [],
    sessions: sessions ?? [],
    healthObservations: (observations ?? []).flatMap((o) => {
      const metricKey = keyById.get(o.metricId);
      return metricKey === undefined ? [] : [{ date: o.date, metricKey }];
    }),
  });
  const delta = facts.finance.expenseDeltaCents;

  return (
    <section
      aria-labelledby="life-week-title"
      className="rounded-xl border border-border bg-card p-5"
    >
      <h3 id="life-week-title" className="text-base font-semibold">
        Áreas da vida na semana
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Calculado agora a partir dos seus registros; não altera o snapshot salvo.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border p-3">
          <h4 className="text-xs font-medium text-muted-foreground">
            <Link to="/financas" className="underline-offset-2 hover:underline">
              Finanças
            </Link>
          </h4>
          {fin === null ? (
            <p className="mt-1 text-sm">Indisponível agora.</p>
          ) : !facts.finance.hasRecords ? (
            <p className="mt-1 text-sm">Sem lançamentos nesta semana.</p>
          ) : (
            <>
              <p className="mt-1 text-lg font-semibold tabular-nums">
                {formatCents(facts.finance.netCents)}
              </p>
              <p className="text-xs text-muted-foreground">
                receitas {formatCents(facts.finance.incomeCents)} · despesas{' '}
                {formatCents(facts.finance.expenseCents)}
                {delta === null
                  ? ''
                  : ` · ${delta === 0 ? 'igual' : delta > 0 ? `+${formatCents(delta)}` : `−${formatCents(-delta)}`} nas despesas vs. semana anterior`}
              </p>
            </>
          )}
          {facts.finance.budgetAlerts.length > 0 && (
            <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
              {facts.finance.budgetAlerts.length} orçamento(s) do mês pedem atenção.
            </p>
          )}
        </div>
        <div className="rounded-lg border border-border p-3">
          <h4 className="text-xs font-medium text-muted-foreground">
            <Link to="/treinamento" className="underline-offset-2 hover:underline">
              Treino
            </Link>
          </h4>
          {sessions === null ? (
            <p className="mt-1 text-sm">Indisponível agora.</p>
          ) : facts.training.sessions === 0 ? (
            <p className="mt-1 text-sm">Nenhuma sessão registrada.</p>
          ) : (
            <p className="mt-1 text-lg font-semibold">
              {facts.training.sessions} sessão(ões) · {formatMinutes(facts.training.minutes)}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Semana anterior: {facts.training.previousSessions} sessão(ões),{' '}
            {formatMinutes(facts.training.previousMinutes)}.
          </p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <h4 className="text-xs font-medium text-muted-foreground">
            <Link to="/saude" className="underline-offset-2 hover:underline">
              Saúde
            </Link>
          </h4>
          {observations === null ? (
            <p className="mt-1 text-sm">Indisponível agora.</p>
          ) : facts.health.daysWithRecords === 0 ? (
            <p className="mt-1 text-sm">Nenhum registro de saúde.</p>
          ) : (
            <p className="mt-1 text-lg font-semibold">
              {facts.health.daysWithRecords} de 7 dias com registro
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {facts.health.metricsLogged} métrica(s) acompanhada(s).
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        “Sem registro” significa que nada foi anotado, não que nada aconteceu.
      </p>
    </section>
  );
}
