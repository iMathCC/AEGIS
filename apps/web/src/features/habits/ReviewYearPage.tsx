import { useState, type FormEvent } from 'react';
import type { ProgressYearDto } from '@personal-os/shared';
import { ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { formatMinutes, useLifeResource } from '@/features/life/shared-helpers';
import { FIELD_CLASS } from '@/features/planning/fields';
import { progressApi } from '@/lib/api';
import { useCurrentDay } from '@/lib/use-current-day';
import { formatNumber, formatScore, MONTH_NAMES } from './format';
import { FormError } from './FormError';
import { ReviewTabs } from './ReviewTabs';
import { useHabitAction } from './use-habit-action';
import { booksPath, cumulative, splitYear } from './year';

export function ReviewYearPage({ timezone }: { readonly timezone: string }) {
  const current = useCurrentDay(timezone).slice(0, 4);
  const [chosen, setChosen] = useState<string | null>(null);
  const year = chosen ?? current;
  const resource = useLifeResource((signal) => progressApi.year(year, signal), [year]);
  const data = resource.data?.year === year ? resource.data : null;
  const shift = (by: number) => setChosen(String(Number(year) + by));
  return (
    <div className="space-y-6">
      <section>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">
          Avaliação
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{year}</h2>
        <div className="mt-4">
          <ReviewTabs />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Ano">
          <Button type="button" variant="outline" onClick={() => shift(-1)}>
            Ano anterior
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={year > current}
            onClick={() => shift(1)}
          >
            Ano seguinte
          </Button>
        </div>
      </section>
      {resource.status === 'error' && (
        <ErrorPanel
          title="Ano indisponível"
          message={resource.error ?? 'Não foi possível carregar o ano.'}
          onRetry={resource.reload}
        />
      )}
      {data === null && resource.status === 'loading' && (
        <LoadingPanel label="Carregando o ano…" lines={4} fill />
      )}
      {data !== null && (
        <>
          <EffortAndResult data={data} />
          <MonthScores data={data} />
          <BooksYear data={data} />
          {year >= current && (
            <QuotaForm
              key={data.books.quarters.map((quarter) => quarter.version ?? 0).join('-')}
              data={data}
              onChanged={resource.reload}
            />
          )}
          <details className="rounded-xl border border-border bg-card p-4 text-sm">
            <summary className="min-h-11 cursor-pointer font-medium">Como ler esta página</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {data.limitations.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

function EffortAndResult({ data }: { readonly data: ProgressYearDto }) {
  return (
    <section aria-labelledby="effort-title" className="rounded-xl border border-border bg-card p-4">
      <h3 id="effort-title" className="text-base font-semibold">
        Esforço e resultado
      </h3>
      {data.habits.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nenhum hábito neste ano.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {data.habits.map((habit) => (
            <li key={habit.id} className="py-3 text-sm">
              <p className="font-medium break-words">{habit.name}</p>
              <dl className="mt-1 grid grid-cols-[5rem_1fr] gap-x-2 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Esforço</dt>
                <dd className="tabular-nums">
                  {habit.due === 0
                    ? 'Nenhum dia respondido'
                    : `${habit.done} de ${habit.due} dias (${Math.round((habit.done / habit.due) * 100)}%)`}
                  {habit.minutes !== null && habit.minutes > 0
                    ? `, ${formatMinutes(habit.minutes)}`
                    : ''}
                </dd>
                <dt className="text-muted-foreground">Resultado</dt>
                <dd className="break-words">
                  {habit.evidence === null
                    ? 'Nenhuma prova registrada'
                    : `${habit.evidence.text} (${habit.evidence.date.split('-').reverse().join('/')})`}
                </dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MonthScores({ data }: { readonly data: ProgressYearDto }) {
  const months = data.months.filter((month) => month.score !== null);
  if (months.length === 0) return null;
  return (
    <section aria-labelledby="scores-title" className="rounded-xl border border-border bg-card p-4">
      <h3 id="scores-title" className="text-base font-semibold">
        Nota de cada mês
      </h3>
      <ul className="mt-3 space-y-2">
        {months.map((month) => (
          <li
            key={month.month}
            className="grid grid-cols-[3rem_1fr_3rem] items-center gap-3 text-sm"
          >
            <span>{MONTH_NAMES[Number(month.month.slice(5)) - 1]}</span>
            <span className="h-3 rounded bg-secondary" aria-hidden="true">
              <span
                className={`block h-3 rounded bg-primary ${month.final ? '' : 'opacity-50'}`}
                style={{ width: `${(month.score ?? 0) * 10}%` }}
              />
            </span>
            <span className="text-right font-medium tabular-nums">
              {formatScore(month.score)}
              {month.final ? '' : '*'}
            </span>
          </li>
        ))}
      </ul>
      {months.some((month) => !month.final) && (
        <p className="mt-2 text-xs text-muted-foreground">*Mês ainda aberto: a nota pode mudar.</p>
      )}
    </section>
  );
}

function BooksYear({ data }: { readonly data: ProgressYearDto }) {
  const { finished, partial, quarters, projected, previousYear } = data.books;
  const done = finished.reduce((sum, value) => sum + value, 0);
  const total = quarters.reduce((sum, quarter) => sum + quarter.target, 0);
  if (done === 0 && total === 0 && partial === 0) return null;
  const lastMonth = data.today.slice(0, 4) === data.year ? Number(data.today.slice(5, 7)) : 12;
  const read = cumulative(finished).slice(0, lastMonth);
  const plan = cumulative(quarters.flatMap(({ target }) => [target / 3, target / 3, target / 3]));
  const top = Math.max(total, done, projected ?? 0, previousYear, 1);
  const summary = `Livros concluídos em ${data.year}: ${done}${total > 0 ? ` de ${total}` : ''}.`;
  return (
    <section
      aria-labelledby="books-year-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="books-year-title" className="text-base font-semibold">
        Livros no ano
      </h3>
      <p className="mt-2 text-3xl font-semibold tabular-nums">
        {done}
        {total > 0 && <span className="text-lg text-muted-foreground"> de {total}</span>}
      </p>
      <p className="mt-1 text-sm">
        {projected === null
          ? 'A projeção aparece depois de quatro semanas.'
          : `Neste ritmo, o ano fecha com cerca de ${formatNumber(Math.round(projected))}.`}
        {previousYear > 0 ? ` No ano anterior foram ${previousYear}.` : ''}
      </p>
      <svg viewBox="0 0 320 150" role="img" aria-label={summary} className="mt-3 w-full max-w-xl">
        <path d="M10 130H310" className="stroke-border" fill="none" />
        {total > 0 && (
          <path
            d={booksPath(plan, top)}
            className="stroke-(--chart-2)"
            strokeWidth="2"
            fill="none"
          />
        )}
        <path d={booksPath(read, top)} className="stroke-success" strokeWidth="3" fill="none" />
        {[0, 3, 6, 9, 11].map((index) => (
          <text
            key={index}
            x={10 + (index + 0.5) * 25}
            y="146"
            textAnchor="middle"
            className="fill-muted-foreground text-[11px]"
          >
            {MONTH_NAMES[index]}
          </text>
        ))}
      </svg>
      <ul className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <li className="flex items-center gap-2">
          <span className="h-1 w-4 bg-success" aria-hidden="true" /> Concluídos
        </li>
        {total > 0 && (
          <li className="flex items-center gap-2">
            <span className="h-0.5 w-4 bg-(--chart-2)" aria-hidden="true" /> Plano
          </li>
        )}
      </ul>
      <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {quarters.map(({ quarter, target }, index) => {
          const value = finished.slice(index * 3, index * 3 + 3).reduce((sum, n) => sum + n, 0);
          return (
            <li key={quarter} className="rounded-lg border border-border bg-background p-3">
              <span className="block text-xs text-muted-foreground">{index + 1}º trimestre</span>
              <span className="block text-lg font-semibold tabular-nums">
                {value}
                {target > 0 ? ` de ${target}` : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function QuotaForm({
  data,
  onChanged,
}: {
  readonly data: ProgressYearDto;
  readonly onChanged: () => void;
}) {
  const [values, setValues] = useState(() =>
    data.books.quarters.map(({ target }) => (target === 0 ? '' : String(target))),
  );
  const [total, setTotal] = useState('');
  const action = useHabitAction(onChanged);
  const closed = (index: number) =>
    data.today > `${data.year}-${String(index * 3 + 3).padStart(2, '0')}-31`;

  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      for (const [index, quarter] of data.books.quarters.entries()) {
        const target = Number(values[index] ?? 0);
        if (closed(index) || target === quarter.target) continue;
        await progressApi.saveTarget(
          { kind: 'books', period: quarter.quarter, ref: '', target },
          crypto.randomUUID(),
          quarter.version ?? undefined,
        );
      }
    });
  }

  return (
    <section aria-labelledby="quota-title" className="rounded-xl border border-border bg-card p-4">
      <h3 id="quota-title" className="text-base font-semibold">
        Plano de livros
      </h3>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          Meta do ano
          <input
            type="number"
            min={0}
            max={800}
            inputMode="numeric"
            className={FIELD_CLASS}
            value={total}
            onChange={(event) => setTotal(event.target.value)}
          />
        </label>
        <Button
          type="button"
          variant="outline"
          disabled={total === ''}
          onClick={() => setValues(splitYear(Number(total)).map(String))}
        >
          Dividir por trimestre
        </Button>
      </div>
      <form onSubmit={submit} aria-label="Cota por trimestre" className="mt-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {data.books.quarters.map(({ quarter }, index) => (
            <label key={quarter} className="text-xs text-muted-foreground">
              {index + 1}º trimestre
              <input
                type="number"
                min={0}
                max={200}
                inputMode="numeric"
                className={`${FIELD_CLASS} disabled:opacity-50`}
                disabled={closed(index)}
                value={values[index]}
                onChange={(event) =>
                  setValues(values.map((value, i) => (i === index ? event.target.value : value)))
                }
              />
            </label>
          ))}
        </div>
        <Button type="submit" className="mt-3" disabled={action.busy}>
          {action.busy ? 'Salvando…' : 'Salvar cotas'}
        </Button>
        <FormError message={action.error} />
      </form>
    </section>
  );
}
