import { Link } from 'react-router';
import type { OpportunityData } from '@personal-os/shared';
import { localDateString } from '@/features/finance/money';
import { ALL_TIME, loadAllRecords } from '@/features/life/load-all';
import { useLifeResource } from '@/features/life/shared-helpers';
import { loadReviewData } from '@/features/reading/review-data';
import { daysSinceBackup } from '@/features/settings/backup-reminder';
import { financeBudgetsApi, personalRecordsApi } from '@/lib/api';
import { useNearViewport } from '@/lib/use-near-viewport';
import { lifeSignals } from './life-today';

/** Pendências das áreas da vida no Hoje, consultadas quando a seção está perto de aparecer. */
export function LifeToday() {
  const [ref, near] = useNearViewport<HTMLElement>();
  return (
    <section
      ref={ref}
      aria-labelledby="today-life-title"
      className="min-h-28 rounded-xl border border-border bg-card p-4"
    >
      <h3 id="today-life-title" className="text-base font-semibold">
        Áreas da vida
      </h3>
      {near ? <LifeSignals /> : <Waiting />}
    </section>
  );
}

function Waiting() {
  return <p className="mt-2 text-sm text-muted-foreground">Carregando pendências…</p>;
}

function LifeSignals() {
  const state = useLifeResource(async (signal) => {
    const today = localDateString(new Date());
    const [notes, review, opportunities, budgets] = await Promise.all([
      loadAllRecords('reading_notes', ALL_TIME, signal),
      loadReviewData(signal),
      personalRecordsApi.list('opportunity', signal),
      financeBudgetsApi.get(today.slice(0, 7), signal),
    ]);
    return lifeSignals({
      today,
      notes,
      reviewStates: review.states,
      opportunities: opportunities.map((o) => o.data as unknown as OpportunityData),
      budgets: budgets.budgets,
      backupAgeDays: daysSinceBackup(),
    });
  }, []);

  if (state.status === 'error')
    return (
      <p role="alert" className="mt-2 text-sm text-destructive">
        Pendências indisponíveis. {state.error}{' '}
        <button type="button" className="min-h-11 underline" onClick={state.reload}>
          Tentar novamente
        </button>
      </p>
    );
  if (state.data === null) return <Waiting />;
  if (state.data.length === 0)
    return <p className="mt-2 text-sm text-muted-foreground">Nenhuma pendência agora.</p>;
  return (
    <ul className="mt-2 space-y-1">
      {state.data.map((signal) => (
        <li key={signal.id}>
          <Link
            to={signal.to}
            className={`text-sm underline-offset-2 hover:underline ${signal.tone === 'alert' ? 'font-medium text-warning' : ''}`}
          >
            {signal.text}
          </Link>
        </li>
      ))}
    </ul>
  );
}
