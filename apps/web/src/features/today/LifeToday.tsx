import { Link } from 'react-router';
import type { OpportunityData } from '@personal-os/shared';
import { localDateString } from '@/features/finance/money';
import { ALL_TIME, loadAllRecords } from '@/features/life/load-all';
import { useLifeResource } from '@/features/life/shared-helpers';
import { loadReviewData } from '@/features/reading/review-data';
import { daysSinceBackup } from '@/features/settings/backup-reminder';
import { financeBudgetsApi, personalRecordsApi } from '@/lib/api';
import { lifeSignals } from './life-today';

/** Pendências das áreas da vida no Hoje. Falha de carga é silenciosa: o cockpit não depende disto. */
export function LifeToday() {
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

  if (state.data === null || state.data.length === 0) return null;
  return (
    <section
      aria-labelledby="today-life-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="today-life-title" className="text-base font-semibold">
        Áreas da vida
      </h3>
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
    </section>
  );
}
