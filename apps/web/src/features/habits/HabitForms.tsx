import { useState, type FormEvent } from 'react';
import {
  MAX_ACTIVE_HABITS,
  type CourseDto,
  type HabitAuto,
  type HabitMonthItemDto,
  type HabitsMonthDto,
} from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS } from '@/features/planning/fields';
import { habitsApi } from '@/lib/api';
import { FormError } from './FormError';
import { DAY_LABEL, WEEKDAYS } from './format';
import { useHabitAction } from './use-habit-action';

/** Corrige a resposta de um dia do mês ainda aberto. */
export function DayCorrection({
  data,
  onChanged,
}: {
  readonly data: HabitsMonthDto;
  readonly onChanged: () => void;
}) {
  const last = data.habits[0]?.days.at(-1)?.date ?? data.today;
  const max = last < data.today ? last : data.today;
  const [habitId, setHabitId] = useState(data.habits[0]?.id ?? '');
  const [date, setDate] = useState(max);
  const action = useHabitAction(onChanged);
  const habit = data.habits.find((item) => item.id === habitId) ?? data.habits[0];
  const day = habit?.days.find((item) => item.date === date && item.date <= data.today);
  const usable = day !== undefined && day.state !== 'inactive';

  function save(state: 'done' | 'missed' | 'excused' | 'cleared') {
    if (habit === undefined || day === undefined) return;
    void action.run((key) =>
      habitsApi.log(habit.id, day.date, { state }, key, day.version ?? undefined),
    );
  }

  return (
    <section
      aria-labelledby="habit-correction-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="habit-correction-title" className="text-base font-semibold">
        Responder ou corrigir um dia
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Folgas justificadas no mês: {data.excusedUsed} de {data.excusedLimit}.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          Hábito
          <select
            className={FIELD_CLASS}
            value={habit?.id ?? ''}
            onChange={(event) => setHabitId(event.target.value)}
          >
            {data.habits.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Dia
          <input
            type="date"
            className={FIELD_CLASS}
            value={date}
            min={`${data.month}-01`}
            max={max}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
      </div>
      <p className="mt-3 text-sm" role="status">
        {usable ? `Situação: ${DAY_LABEL[day.state]}.` : 'O hábito não vale nesse dia.'}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(
          [
            ['done', 'Fiz'],
            ['missed', 'Faltei'],
            ['excused', 'Folga'],
            ['cleared', 'Limpar'],
          ] as const
        ).map(([state, label]) => (
          <Button
            key={state}
            type="button"
            variant="outline"
            disabled={!usable || action.busy}
            onClick={() => save(state)}
          >
            {label}
          </Button>
        ))}
      </div>
      <FormError message={action.error} />
    </section>
  );
}

/** Lista, inclui, altera e encerra hábitos. */
export function HabitSettings({
  habits,
  courses,
  onChanged,
}: {
  readonly habits: readonly HabitMonthItemDto[];
  readonly courses: readonly CourseDto[];
  /** Recebe o início informado, para mostrar o mês em que o hábito novo começa. */
  readonly onChanged: (startDate?: string) => void;
}) {
  const active = habits.filter((habit) => habit.endDate === null);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section
      aria-labelledby="habit-settings-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="habit-settings-title" className="text-base font-semibold">
        Seus hábitos
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Peso e folgas alterados valem a partir do mês atual; meses anteriores não mudam.
      </p>
      <ul className="mt-3 divide-y divide-border">
        {active.map((habit) => (
          <li key={habit.id} className="py-3">
            {editing === habit.id ? (
              <HabitForm
                habit={habit}
                courses={courses}
                onSaved={() => {
                  setEditing(null);
                  onChanged();
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium break-words">{habit.name}</p>
                  <p className="text-xs text-muted-foreground">{summary(habit, courses)}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={`Editar ${habit.name}`}
                  onClick={() => setEditing(habit.id)}
                >
                  Editar
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {active.length < MAX_ACTIVE_HABITS && (
        <div className="mt-3 border-t border-border pt-4">
          <h4 className="text-sm font-semibold">Novo hábito</h4>
          <HabitForm key={active.length} courses={courses} onSaved={onChanged} />
        </div>
      )}
    </section>
  );
}

function autoLabel(auto: HabitAuto | null, courses: readonly CourseDto[]): string {
  if (auto === null) return '';
  if (auto.kind === 'training') return 'marca com qualquer treino';
  const course = courses.find((item) => item.id === auto.ref)?.title;
  return `marca com ${auto.minutes} min de ${course ?? 'estudo'}`;
}

function summary(habit: HabitMonthItemDto, courses: readonly CourseDto[]): string {
  const rest = habit.restDays.map((day) => WEEKDAYS[day]).join(', ');
  return [
    habit.minimum,
    `peso ${habit.weight}`,
    rest === '' ? 'sem folga fixa' : `folga: ${rest}`,
    autoLabel(habit.auto, courses),
  ]
    .filter((part) => part !== '')
    .join(' · ');
}

function HabitForm({
  habit,
  courses,
  onSaved,
  onCancel,
}: {
  readonly habit?: HabitMonthItemDto;
  readonly courses: readonly CourseDto[];
  readonly onSaved: (startDate?: string) => void;
  readonly onCancel?: () => void;
}) {
  const [name, setName] = useState(habit?.name ?? '');
  const [minimum, setMinimum] = useState(habit?.minimum ?? '');
  const [weight, setWeight] = useState(habit?.weight ?? 1);
  const [restDays, setRestDays] = useState<readonly number[]>(habit?.restDays ?? []);
  const [auto, setAuto] = useState<HabitAuto | null>(habit?.auto ?? null);
  const [startDate, setStartDate] = useState('');
  const [confirming, setConfirming] = useState(false);
  const action = useHabitAction(() => onSaved(startDate === '' ? undefined : startDate));

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = { name, minimum, weight, restDays: [...restDays], auto };
    void action.run((key) =>
      habit === undefined
        ? habitsApi.create({ ...input, ...(startDate === '' ? {} : { startDate }) }, key)
        : habitsApi.update(habit.id, input, key, habit.version),
    );
  }

  function toggle(day: number) {
    setRestDays((days) =>
      days.includes(day) ? days.filter((item) => item !== day) : [...days, day].sort(),
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-label={habit === undefined ? 'Novo hábito' : `Editar ${habit.name}`}
      className="mt-2 space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          Nome
          <input
            className={FIELD_CLASS}
            required
            maxLength={60}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          O que conta como feito
          <input
            className={FIELD_CLASS}
            maxLength={120}
            autoComplete="off"
            value={minimum}
            onChange={(event) => setMinimum(event.target.value)}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Peso na nota
          <select
            className={FIELD_CLASS}
            value={weight}
            onChange={(event) => setWeight(Number(event.target.value))}
          >
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        {habit === undefined && (
          <label className="text-xs text-muted-foreground">
            Começa em (vazio = hoje)
            <input
              type="date"
              className={FIELD_CLASS}
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </label>
        )}
      </div>
      <AutoFields auto={auto} courses={courses} onChange={setAuto} />
      <fieldset>
        <legend className="text-xs text-muted-foreground">Folga fixa</legend>
        <div className="mt-1 flex flex-wrap gap-x-4">
          {WEEKDAYS.map((label, day) => (
            <label key={label} className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={restDays.includes(day)}
                onChange={() => toggle(day)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? 'Salvando…' : habit === undefined ? 'Adicionar hábito' : 'Salvar'}
        </Button>
        {onCancel !== undefined && (
          <Button type="button" variant="outline" disabled={action.busy} onClick={onCancel}>
            Cancelar
          </Button>
        )}
        {habit !== undefined && (
          <Button
            type="button"
            variant={confirming ? 'destructive' : 'outline'}
            disabled={action.busy}
            onClick={() => {
              if (!confirming) setConfirming(true);
              else
                void action.run((key) =>
                  habitsApi.update(habit.id, { archive: true }, key, habit.version),
                );
            }}
          >
            {confirming ? 'Confirmar encerramento' : 'Encerrar hábito'}
          </Button>
        )}
      </div>
      <FormError message={action.error} />
    </form>
  );
}

/** Escolhe o registro que marca o hábito sozinho, para não digitar a mesma coisa duas vezes. */
function AutoFields({
  auto,
  courses,
  onChange,
}: {
  readonly auto: HabitAuto | null;
  readonly courses: readonly CourseDto[];
  readonly onChange: (auto: HabitAuto | null) => void;
}) {
  function choose(kind: string) {
    if (kind === 'study') onChange({ kind, ref: null, minutes: 25 });
    else onChange(kind === 'training' ? { kind } : null);
  }
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-xs text-muted-foreground">
        Marcar sozinho com
        <select
          className={FIELD_CLASS}
          value={auto?.kind ?? ''}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="">Nada, eu marco</option>
          <option value="study">Sessão de estudo</option>
          <option value="training">Sessão de treino</option>
        </select>
      </label>
      {auto?.kind === 'study' && (
        <>
          <label className="text-xs text-muted-foreground">
            Matéria
            <select
              className={FIELD_CLASS}
              value={auto.ref ?? ''}
              onChange={(event) =>
                onChange({ ...auto, ref: event.target.value === '' ? null : event.target.value })
              }
            >
              <option value="">Todas sem hábito próprio</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Minutos no dia
            <input
              type="number"
              required
              min={1}
              max={1440}
              inputMode="numeric"
              className={FIELD_CLASS}
              value={auto.minutes || ''}
              onChange={(event) => onChange({ ...auto, minutes: Number(event.target.value) })}
            />
          </label>
        </>
      )}
    </div>
  );
}
