import { useState } from 'react';
import type { CourseDto, HabitsMonthDto, ProgressMonthDto } from '@personal-os/shared';
import { ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { useLifeResource } from '@/features/life/shared-helpers';
import { habitsApi, progressApi, studiesApi } from '@/lib/api';
import { useCurrentDay } from '@/lib/use-current-day';
import { formatScore, monthLabel, shiftMonth } from './format';
import { DayCorrection, HabitSettings } from './HabitForms';
import { HabitGrid } from './HabitGrid';
import {
  BooksCard,
  EvidenceCard,
  MonthReview,
  PreviousChange,
  TargetsCard,
} from './ProgressSections';
import { ReviewTabs } from './ReviewTabs';
import { TargetSettings } from './TargetSettings';

/** Revisão do mês: a mesma tela mostra o mês em andamento e o mês fechado. */
export function HabitsMonthPage({ timezone }: { readonly timezone: string }) {
  const current = useCurrentDay(timezone).slice(0, 7);
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? current;
  const resource = useLifeResource((signal) => habitsApi.month(month, signal), [month]);
  // Enquanto o novo mês carrega, os dados na memória ainda são do anterior.
  const data = resource.data?.month === month ? resource.data : null;
  const progress = useLifeResource((signal) => progressApi.month(month, signal), [month]);
  const progressData = progress.data?.month === month ? progress.data : null;

  function changed(startDate?: string) {
    resource.reload();
    if (startDate !== undefined && startDate.slice(0, 7) > month) setChosen(startDate.slice(0, 7));
  }

  return (
    <div className="space-y-6">
      <section>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">
          Avaliação
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          {monthLabel(month)}
        </h2>
        <div className="mt-4">
          <ReviewTabs />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Mês">
          <Button type="button" variant="outline" onClick={() => setChosen(shiftMonth(month, -1))}>
            Mês anterior
          </Button>
          {/* O mês seguinte ao atual serve para conferir hábitos que ainda vão começar. */}
          <Button
            type="button"
            variant="outline"
            disabled={month > current}
            onClick={() => setChosen(shiftMonth(month, 1))}
          >
            Mês seguinte
          </Button>
        </div>
      </section>

      {resource.status === 'error' && (
        <ErrorPanel
          title="Mês indisponível"
          message={resource.error ?? 'Não foi possível carregar o mês.'}
          onRetry={resource.reload}
        />
      )}
      {data === null && resource.status === 'loading' && (
        <LoadingPanel label="Carregando o mês…" lines={4} fill />
      )}
      {progress.status === 'error' && (
        <ErrorPanel
          title="Metas indisponíveis"
          message={progress.error ?? 'Não foi possível carregar as metas do mês.'}
          onRetry={progress.reload}
        />
      )}
      {data !== null && (
        <MonthView
          key={month}
          data={data}
          progress={progressData}
          onChanged={changed}
          onProgressChanged={progress.reload}
        />
      )}
    </div>
  );
}

function MonthView({
  data,
  progress,
  onChanged,
  onProgressChanged,
}: {
  readonly data: HabitsMonthDto;
  readonly progress: ProgressMonthDto | null;
  readonly onChanged: (startDate?: string) => void;
  readonly onProgressChanged: () => void;
}) {
  const current = data.today.slice(0, 7);
  const isPast = data.month < current;
  const started = data.month <= current;
  const empty = data.habits.length === 0;
  const [configuring, setConfiguring] = useState(empty);
  return (
    <>
      {empty ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Nenhum hábito neste mês.
          {isPast ? '' : ' Adicione o primeiro abaixo para começar a acompanhar.'}
        </p>
      ) : (
        <>
          <ScoreCard data={data} />
          {progress !== null && <PreviousChange data={progress} />}
          <section
            aria-labelledby="habit-grid-title"
            className="rounded-xl border border-border bg-card p-4"
          >
            <h3 id="habit-grid-title" className="mb-3 text-base font-semibold">
              Tracker diário
            </h3>
            <HabitGrid habits={data.habits} />
          </section>
        </>
      )}
      {progress !== null && (
        <>
          <TargetsCard data={progress} />
          <BooksCard data={progress} />
        </>
      )}
      {!empty && data.open && started && (
        <DayCorrection data={data} onChanged={() => onChanged()} />
      )}
      {!empty && started && progress !== null && (
        <>
          <EvidenceCard data={progress} habits={data.habits} onChanged={onProgressChanged} />
          <MonthReview month={data.month} review={progress.review} onChanged={onProgressChanged} />
        </>
      )}
      {!isPast && (
        <Button
          type="button"
          variant="outline"
          aria-expanded={configuring}
          onClick={() => setConfiguring(!configuring)}
        >
          Configurar hábitos e metas
        </Button>
      )}
      {!isPast && configuring && (
        <Settings
          data={data}
          progress={progress}
          onChanged={onChanged}
          onProgressChanged={onProgressChanged}
        />
      )}
      <details className="rounded-xl border border-border bg-card p-4 text-sm">
        <summary className="min-h-11 cursor-pointer font-medium">Como a nota é calculada</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {[...data.limitations, ...(progress?.limitations ?? [])].map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </details>
    </>
  );
}

const NO_COURSES: readonly CourseDto[] = [];

function Settings({
  data,
  progress,
  onChanged,
  onProgressChanged,
}: {
  readonly data: HabitsMonthDto;
  readonly progress: ProgressMonthDto | null;
  readonly onChanged: (startDate?: string) => void;
  readonly onProgressChanged: () => void;
}) {
  const courses = useLifeResource((signal) => studiesApi.courses(signal), []);
  const active = courses.data?.filter((course) => course.status !== 'dropped') ?? NO_COURSES;
  return (
    <>
      {courses.status === 'error' && (
        <p role="alert" className="text-sm text-destructive">
          Matérias indisponíveis. {courses.error}{' '}
          <button type="button" className="min-h-11 underline" onClick={courses.reload}>
            Tentar novamente
          </button>
        </p>
      )}
      <HabitSettings habits={data.habits} courses={active} onChanged={onChanged} />
      {progress !== null && (
        <TargetSettings data={progress} courses={active} onChanged={onProgressChanged} />
      )}
    </>
  );
}

function headline(data: HabitsMonthDto): { label: string; value: string } {
  if (data.projected !== null) {
    const { low, high } = data.projected;
    return {
      label: 'Deve fechar entre',
      value: low === high ? formatScore(low) : `${formatScore(low)} e ${formatScore(high)}`,
    };
  }
  return { label: data.open ? 'Nota até agora' : 'Nota do mês', value: formatScore(data.score) };
}

function outlook(data: HabitsMonthDto): string {
  if (!data.open) return 'Mês encerrado: a nota é definitiva.';
  if (data.score === null) return 'Ainda não há dias respondidos neste mês.';
  if (data.month < data.today.slice(0, 7))
    return 'O mês acabou, mas ainda aceita correção até o dia 5.';
  const best = `Sem novas faltas, o mês pode chegar a ${formatScore(data.best)}.`;
  return data.projected === null
    ? `${best} A projeção aparece com 7 dias respondidos em cada hábito.`
    : `Nota até agora: ${formatScore(data.score)}. ${best}`;
}

function ScoreCard({ data }: { readonly data: HabitsMonthDto }) {
  const { label, value } = headline(data);
  return (
    <section
      aria-labelledby="habit-score-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="habit-score-title" className="text-sm font-normal text-muted-foreground">
        {label}
      </h3>
      <p className="mt-1 text-4xl font-semibold tabular-nums">{value}</p>
      <p className="mt-2 text-sm">{outlook(data)}</p>
      <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {data.habits.map((habit) => (
          <li key={habit.id} className="rounded-lg border border-border bg-background p-3">
            <span className="block text-xl font-semibold tabular-nums">
              {formatScore(habit.score)}
            </span>
            <span className="block text-xs break-words text-muted-foreground">
              {habit.name}
              {habit.weight > 1 ? ` · peso ${habit.weight}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
