import { LoadingPanel } from '@/components/states';
import { formatMinutes, useLifeResource } from '@/features/life/shared-helpers';
import { loadAllRecords } from '@/features/life/load-all';
import { localDateString } from '@/features/finance/money';
import { shift, weekStreak, weeklyBuckets } from './insights';

export function TrainingInsights({ refreshKey }: { readonly refreshKey: number }) {
  const today = localDateString(new Date());
  const from = shift(today, -7 * 8);
  const state = useLifeResource(
    (signal) => loadAllRecords('training_sessions', { from, to: today }, signal),
    [today, refreshKey],
  );
  if (state.data === null) {
    return state.status === 'loading' ? (
      <LoadingPanel label="Carregando o painel de treino…" />
    ) : null;
  }
  const buckets = weeklyBuckets(state.data, today);
  const current = buckets[buckets.length - 1]!;
  const previous = buckets[buckets.length - 2]!;
  const streak = weekStreak(buckets);
  const maxMinutes = Math.max(1, ...buckets.map((b) => b.minutes));
  const delta = current.minutes - previous.minutes;

  return (
    <section className="rounded-xl border border-border bg-card p-5" aria-label="Painel de treino">
      <h2 className="text-lg font-semibold">Suas últimas semanas</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Stat
          label="Esta semana"
          value={`${current.sessions} sessão(ões)`}
          hint={`${formatMinutes(current.minutes)} em ${current.activeDays} dia(s)`}
        />
        <Stat
          label="Semana passada"
          value={`${previous.sessions} sessão(ões)`}
          hint={`${formatMinutes(previous.minutes)} · esta semana ${delta === 0 ? 'igual' : delta > 0 ? `+${formatMinutes(delta)}` : `−${formatMinutes(-delta)}`}`}
        />
        <Stat
          label="Sequência"
          value={streak === 0 ? '—' : `${streak} semana(s)`}
          hint={streak === 0 ? 'Registre uma sessão para começar' : 'semanas seguidas com treino'}
        />
      </div>
      <ul className="mt-4 space-y-1" aria-label="Minutos treinados por semana">
        {buckets.map((bucket) => (
          <li key={bucket.weekStart} className="flex items-center gap-3 text-xs">
            <span className="w-14 shrink-0 text-muted-foreground">
              {bucket.weekStart.slice(8)}/{bucket.weekStart.slice(5, 7)}
            </span>
            <span className="h-2 flex-1 rounded bg-muted" aria-hidden="true">
              <span
                className="block h-2 rounded bg-primary"
                style={{ width: `${Math.round((bucket.minutes / maxMinutes) * 100)}%` }}
              />
            </span>
            <span className="w-24 shrink-0 text-right tabular-nums">
              {bucket.sessions === 0 ? 'sem registro' : formatMinutes(bucket.minutes)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        “Sem registro” não significa que você não treinou: apenas que nada foi anotado.
      </p>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
