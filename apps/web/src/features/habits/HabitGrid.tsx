import type { HabitDayStateDto, HabitMonthItemDto } from '@personal-os/shared';
import { describeHabitMonth } from './format';

/** Forma e cor mudam juntas: o estado não depende só da cor. */
const MARK: Record<HabitDayStateDto, string> = {
  done: 'h-5 w-full rounded-sm bg-success',
  missed: 'h-5 w-full rounded-sm border-2 border-destructive',
  pending: 'h-5 w-full rounded-sm border-2 border-dotted border-warning',
  open: 'h-5 w-full rounded-sm border border-dashed border-primary',
  rest: 'h-0.5 w-full bg-muted-foreground',
  excused: 'h-0.5 w-full bg-muted-foreground',
  upcoming: 'size-1 rounded-full bg-muted-foreground/60',
  inactive: '',
};

const LEGEND: ReadonlyArray<[HabitDayStateDto, string]> = [
  ['done', 'Feito'],
  ['missed', 'Falta'],
  ['pending', 'Pendente'],
  ['open', 'Hoje'],
  ['rest', 'Folga'],
  ['upcoming', 'Por vir'],
];

export function HabitGrid({ habits }: { readonly habits: readonly HabitMonthItemDto[] }) {
  return (
    <div className="space-y-4">
      {habits.map((habit) => (
        <div key={habit.id}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 font-medium break-words">{habit.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {habit.done} de {habit.done + habit.missed} dias
            </span>
          </div>
          <div
            role="img"
            aria-label={describeHabitMonth(habit)}
            className="mt-1 flex h-6 items-center gap-0.5 sm:gap-1"
          >
            {habit.days.map((day) => (
              <span key={day.date} className="flex flex-1 justify-center">
                <span className={MARK[day.state]} />
              </span>
            ))}
          </div>
        </div>
      ))}
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {LEGEND.map(([state, label]) => (
          <li key={state} className="flex items-center gap-1.5">
            <span className="flex w-2.5 justify-center" aria-hidden="true">
              <span className={MARK[state]} />
            </span>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
