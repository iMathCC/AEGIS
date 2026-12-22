import { LoadingPanel } from '@/components/states';
import { Sparkline } from '@/components/Sparkline';
import { formatHealthValue, healthLabel } from '@/features/notebook/health-metrics';
import { loadAllRecords, ALL_TIME } from '@/features/life/load-all';
import { useLifeResource } from '@/features/life/shared-helpers';
import { localDateString } from '@/features/finance/money';
import { checkInDays, compareWindows, dailySeries, shift } from './insights';

const TRACKED = ['peso', 'sono', 'agua', 'passos', 'humor', 'energia', 'fc_repouso'] as const;

const DIRECTION_TEXT = { up: 'subiu', down: 'caiu', flat: 'ficou estável' } as const;

export function HealthInsights({ refreshKey }: { readonly refreshKey: number }) {
  const today = localDateString(new Date());
  const from = shift(today, -29);
  const state = useLifeResource(
    async (signal) => {
      const [metrics, observations] = await Promise.all([
        loadAllRecords('health_metrics', ALL_TIME, signal),
        loadAllRecords('health_observations', { from, to: today }, signal),
      ]);
      return { metrics, observations };
    },
    [today, refreshKey],
  );
  if (state.data === null) {
    return state.status === 'loading' ? (
      <LoadingPanel label="Carregando o painel de saúde…" />
    ) : null;
  }
  const keyById = new Map(state.data.metrics.map((m) => [m.id, m.key]));
  const byKey = new Map<string, { date: string; value: number }[]>();
  for (const o of state.data.observations) {
    const key = keyById.get(o.metricId);
    if (key === undefined) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), { date: o.date, value: o.value }]);
  }
  const checkIns = checkInDays(
    state.data.observations.map((o) => o.date),
    today,
  );
  const cards = TRACKED.filter((key) => byKey.has(key));

  return (
    <section className="rounded-xl border border-border bg-card p-5" aria-label="Painel de saúde">
      <h2 className="text-lg font-semibold">Seus últimos 30 dias</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Você registrou algo em {checkIns} dos últimos 7 dias.
      </p>
      {cards.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nada registrado nos últimos 30 dias. Use “Registrar do caderno” acima.
        </p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {cards.map((key) => {
            const series = dailySeries(byKey.get(key) ?? []);
            const last = series[series.length - 1]!;
            const trend = compareWindows(series, today);
            return (
              <div key={key} className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">{healthLabel(key)}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {formatHealthValue(key, last.value)}
                </p>
                <p className="text-xs text-muted-foreground">
                  em {last.date.split('-').reverse().slice(0, 2).join('/')} ·{' '}
                  {trend === null
                    ? 'tendência: registros insuficientes'
                    : `média ${DIRECTION_TEXT[trend.direction]} vs. 7 dias anteriores (${formatHealthValue(key, Math.round(trend.previousAverage))} → ${formatHealthValue(key, Math.round(trend.recentAverage))})`}
                </p>
                <div className="mt-2">
                  <Sparkline
                    points={series.map((p) => ({ label: p.date, value: p.value }))}
                    title={healthLabel(key)}
                    format={(value) => formatHealthValue(key, Math.round(value))}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Observações informadas por você; não são medições clínicas nem recomendação. Mudanças entre
        períodos não indicam causa.
      </p>
    </section>
  );
}
