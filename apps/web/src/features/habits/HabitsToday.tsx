import { Link } from 'react-router';
import type { HabitTodayItemDto, SaveHabitLogRequest } from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { useLifeResource } from '@/features/life/shared-helpers';
import { ACTION_CLASS } from '@/features/today/styles';
import { habitsApi } from '@/lib/api';
import { DAY_LABEL, dayLabel } from './format';
import { useHabitAction } from './use-habit-action';

const ANSWERS = [
  { state: 'done', label: 'Fiz' },
  { state: 'missed', label: 'Faltei' },
  { state: 'excused', label: 'Folga' },
] as const;

/** Tracker do dia no Hoje: um toque por hábito e a resposta do que ficou pendente. */
export function HabitsToday({ today }: { readonly today: string }) {
  const resource = useLifeResource((signal) => habitsApi.today(signal), [today]);
  const action = useHabitAction(resource.reload);
  const data = resource.data;
  const loading = data === null && resource.status === 'loading';

  function answer(item: HabitTodayItemDto, state: SaveHabitLogRequest['state']) {
    void action.run((key) =>
      habitsApi.log(item.id, item.day.date, { state }, key, item.day.version ?? undefined),
    );
  }

  return (
    <section
      aria-labelledby="habits-today-title"
      // Reserva a altura de quatro hábitos enquanto carrega, para o resto do Hoje não saltar.
      className={`rounded-xl border border-border bg-card p-4 ${loading ? 'min-h-88' : ''}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="habits-today-title" className="text-base font-semibold">
          Mínimos do dia
        </h3>
        {data !== null && data.habits.length > 0 && (
          <span className="text-sm font-medium tabular-nums">
            {data.habits.filter((item) => item.day.state === 'done').length} de {data.habits.length}
          </span>
        )}
      </div>
      {resource.status === 'error' && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          Hábitos indisponíveis. {resource.error}{' '}
          <button type="button" className="min-h-11 underline" onClick={resource.reload}>
            Tentar novamente
          </button>
        </p>
      )}
      {loading && <p className="mt-2 text-sm text-muted-foreground">Carregando hábitos…</p>}
      {data !== null && data.habits.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          Nenhum hábito vale para hoje. Defina os seus em{' '}
          <Link className="text-foreground underline" to="/revisao/mes">
            Revisão do mês
          </Link>
          .
        </p>
      )}
      {data !== null && data.habits.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {data.habits.map((item) => (
            <TodayRow key={item.id} item={item} busy={action.busy} onAnswer={answer} />
          ))}
        </ul>
      )}
      {data !== null && data.pending.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <h4 className="text-sm font-semibold">Ficou sem resposta</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Depois de dois dias, a falta de resposta conta como falta.
          </p>
          <ul className="mt-2 space-y-3">
            {data.pending.map((item) => (
              <li key={`${item.id}:${item.day.date}`}>
                <p className="text-sm">
                  <span className="font-medium">{item.name}</span>, {dayLabel(item.day.date)}
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {ANSWERS.map((option) => (
                    <Button
                      key={option.state}
                      type="button"
                      variant="outline"
                      disabled={action.busy}
                      aria-label={`${item.name}, ${dayLabel(item.day.date)}: ${option.label}`}
                      onClick={() => answer(item, option.state)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {action.error !== null && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {action.error}
        </p>
      )}
      {data !== null && data.habits.length > 0 && (
        <Link className={`${ACTION_CLASS} mt-4`} to="/revisao/mes">
          Ver o mês
        </Link>
      )}
    </section>
  );
}

function TodayRow({
  item,
  busy,
  onAnswer,
}: {
  readonly item: HabitTodayItemDto;
  readonly busy: boolean;
  readonly onAnswer: (item: HabitTodayItemDto, state: SaveHabitLogRequest['state']) => void;
}) {
  const done = item.day.state === 'done';
  const note = item.day.auto
    ? 'Marcado pelo registro de hoje'
    : item.day.state === 'open' || done
      ? item.minimum
      : DAY_LABEL[item.day.state];
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-sm font-medium break-words">{item.name}</span>
        {note !== '' && <span className="block text-xs text-muted-foreground">{note}</span>}
      </span>
      {item.day.auto ? (
        <span className="inline-flex min-h-11 w-24 shrink-0 items-center justify-center text-sm font-medium text-success">
          Feito
        </span>
      ) : (
        <Button
          type="button"
          variant={done ? 'default' : 'outline'}
          className="w-24 shrink-0"
          disabled={busy}
          aria-label={done ? `Feito: ${item.name}. Desfazer` : `Marcar ${item.name}`}
          onClick={() => onAnswer(item, done ? 'cleared' : 'done')}
        >
          {done ? 'Feito' : 'Marcar'}
        </Button>
      )}
    </li>
  );
}
