import { useState, type FormEvent } from 'react';
import {
  TRAINING_TAGS,
  TRAINING_TAG_LABEL,
  type CourseDto,
  type ProgressMonthDto,
  type SaveTargetRequest,
  type TargetDto,
  type TrainingTag,
} from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS } from '@/features/planning/fields';
import { progressApi } from '@/lib/api';
import { FormError } from './FormError';
import { useHabitAction } from './use-habit-action';

/** "study:", "study:<curso>" ou "training:<etiqueta>": identifica a meta no seletor. */
type Choice = string;

const keyOf = (target: Pick<TargetDto, 'kind' | 'ref'>): Choice => `${target.kind}:${target.ref}`;

function requestFor(choice: Choice, period: string, value: number): SaveTargetRequest {
  const [kind, ref = ''] = choice.split(':');
  return kind === 'training'
    ? { kind: 'training', period, ref: ref as TrainingTag, target: value }
    : { kind: 'study', period, ref, target: value * 60 };
}

/** Define ou altera as metas de estudo e treino do mês. Livros ficam na página Ano. */
export function TargetSettings({
  data,
  courses,
  onChanged,
}: {
  readonly data: ProgressMonthDto;
  readonly courses: readonly CourseDto[];
  readonly onChanged: () => void;
}) {
  const [choice, setChoice] = useState<Choice>('study:');
  const [value, setValue] = useState('');
  const action = useHabitAction(onChanged);
  const existing = data.targets.find((target) => keyOf(target) === choice);
  const isStudy = choice.startsWith('study');

  async function save(amount: number) {
    const done = await action.run((key) =>
      progressApi.saveTarget(requestFor(choice, data.month, amount), key, existing?.version),
    );
    if (done) setValue('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save(Number(value));
  }

  return (
    <section
      aria-labelledby="target-settings-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="target-settings-title" className="text-base font-semibold">
        Definir metas do mês
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Depois do dia 1º, a meta original continua aparecendo ao lado da nova.
      </p>
      <form onSubmit={submit} aria-label="Meta do mês" className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          Meta de
          <select
            className={FIELD_CLASS}
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
          >
            <option value="study:">Estudo (matérias sem meta própria)</option>
            {courses.map((course) => (
              <option key={course.id} value={`study:${course.id}`}>
                Estudo: {course.title}
              </option>
            ))}
            {TRAINING_TAGS.map((tag) => (
              <option key={tag} value={`training:${tag}`}>
                Treino: {TRAINING_TAG_LABEL[tag]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          {isStudy ? 'Horas no mês' : 'Dias no mês'}
          <input
            type="number"
            required
            min={1}
            max={isStudy ? 700 : 31}
            step={1}
            inputMode="numeric"
            className={FIELD_CLASS}
            value={value}
            placeholder={
              existing === undefined
                ? ''
                : `atual: ${isStudy ? Math.round(existing.target / 60) : existing.target}`
            }
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={action.busy}>
            {existing === undefined ? 'Definir meta' : 'Alterar meta'}
          </Button>
          {existing !== undefined && (
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => void save(0)}
            >
              Retirar meta
            </Button>
          )}
        </div>
      </form>
      <FormError message={action.error} />
    </section>
  );
}
