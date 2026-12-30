import { useState, type FormEvent } from 'react';
import type {
  HabitMonthItemDto,
  MonthReviewDto,
  ProgressMonthDto,
  TargetDto,
  TargetStatusDto,
} from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { formatMinutes } from '@/features/life/shared-helpers';
import { FIELD_CLASS, TEXTAREA_CLASS } from '@/features/planning/fields';
import { progressApi } from '@/lib/api';
import { formatNumber, monthLabel, shiftMonth } from './format';
import { FormError } from './FormError';
import { useHabitAction } from './use-habit-action';

const STATUS: Record<TargetStatusDto, { label: string; text: string; bar: string }> = {
  met: { label: 'Cumprida', text: 'text-success', bar: 'bg-success' },
  missed: { label: 'Não cumprida', text: 'text-destructive', bar: 'bg-destructive' },
  early: { label: 'Cedo para projetar', text: 'text-muted-foreground', bar: 'bg-primary' },
  above: { label: 'Vai ultrapassar', text: 'text-success', bar: 'bg-success' },
  on: { label: 'Vai atingir', text: 'text-success', bar: 'bg-success' },
  near: { label: 'Por pouco', text: 'text-warning', bar: 'bg-warning' },
  below: { label: 'Vai ficar abaixo', text: 'text-destructive', bar: 'bg-destructive' },
};
/** O que pede ação vem primeiro. */
const ORDER: readonly TargetStatusDto[] = [
  'below',
  'missed',
  'near',
  'early',
  'on',
  'above',
  'met',
];

function amount(target: Pick<TargetDto, 'kind'>, value: number): string {
  if (target.kind === 'study') return formatMinutes(Math.round(value));
  if (target.kind === 'training') return `${formatNumber(value)} ${value === 1 ? 'dia' : 'dias'}`;
  return formatNumber(value);
}

function targetHint(target: TargetDto): string {
  if (target.remaining === null) return '';
  const days = target.daysLeft === 1 ? '1 dia' : `${target.daysLeft} dias`;
  if (target.kind === 'study') {
    const daily = formatMinutes(Math.ceil(target.remaining / target.daysLeft));
    return `Para fechar, ${daily} por dia nos ${days} que restam.`;
  }
  if (target.remaining > target.daysLeft)
    return `Faltam ${target.remaining} em ${days}: não dá mais para fechar.`;
  return `Faltam ${target.remaining} em ${days}.`;
}

function TargetBar({ target }: { readonly target: TargetDto }) {
  const status = STATUS[target.status];
  // A meta fica em 80% da barra, para caber quem passa dela.
  const width = (value: number) => `${Math.min(100, (value / target.target) * 80)}%`;
  return (
    <li>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 font-medium break-words">{target.label}</span>
        <span className={`shrink-0 font-medium ${status.text}`}>{status.label}</span>
      </div>
      <div className="relative mt-2 h-3 rounded bg-secondary" aria-hidden="true">
        {target.projected !== null && (
          <div
            className={`absolute inset-y-0 left-0 rounded opacity-35 ${status.bar}`}
            style={{ width: width(target.projected) }}
          />
        )}
        <div
          className={`absolute inset-y-0 left-0 rounded ${status.bar}`}
          style={{ width: width(target.value) }}
        />
        <div className="absolute -inset-y-1 left-[80%] w-0.5 bg-foreground" />
      </div>
      <p className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
        <span>
          {amount(target, target.value)} de {amount(target, target.target)}
          {target.changedFrom === null ? '' : ` (a meta era ${amount(target, target.changedFrom)})`}
        </span>
        {target.projected !== null && <span>Projeção: {amount(target, target.projected)}</span>}
      </p>
      {target.status !== 'above' && target.status !== 'on' && targetHint(target) !== '' && (
        <p className="mt-1 text-xs">{targetHint(target)}</p>
      )}
    </li>
  );
}

export function TargetsCard({ data }: { readonly data: ProgressMonthDto }) {
  if (data.targets.length === 0) return null;
  const sorted = [...data.targets].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status),
  );
  return (
    <section
      aria-labelledby="month-targets-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="month-targets-title" className="text-base font-semibold">
        Metas do mês
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Cor cheia: feito. Cor clara: projeção. Traço: meta.
      </p>
      <ul className="mt-4 space-y-5">
        {sorted.map((target) => (
          <TargetBar key={`${target.kind}:${target.ref}`} target={target} />
        ))}
      </ul>
    </section>
  );
}

export function BooksCard({ data }: { readonly data: ProgressMonthDto }) {
  const { quarter, finished, partial, target, pagesPerWeek } = data.books;
  if (target === null && finished === 0) return null;
  const slots = Math.max(target?.target ?? 0, finished + (partial > 0 ? 1 : 0));
  return (
    <section
      aria-labelledby="quarter-books-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="quarter-books-title" className="text-base font-semibold">
          Livros do {quarter.slice(6)}º trimestre
        </h3>
        {target !== null && (
          <span className={`text-sm font-medium ${STATUS[target.status].text}`}>
            {STATUS[target.status].label}
          </span>
        )}
      </div>
      {slots <= 24 && (
        <div className="mt-3 flex h-7 gap-1" aria-hidden="true">
          {Array.from({ length: slots }, (_, index) => (
            <span
              key={index}
              className={`flex-1 rounded-sm ${index < finished ? 'bg-success' : 'bg-secondary'}`}
            />
          ))}
        </div>
      )}
      <p className="mt-2 text-sm">
        {finished} {finished === 1 ? 'concluído' : 'concluídos'}
        {target === null ? '' : ` de ${target.target}`}
        {partial > 0 ? `, mais ${formatNumber(partial)} em andamento` : ''}.
      </p>
      {pagesPerWeek !== null && pagesPerWeek > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Para fechar a cota, cerca de {pagesPerWeek} páginas por semana, pela média dos seus
          livros.
        </p>
      )}
    </section>
  );
}

export function PreviousChange({ data }: { readonly data: ProgressMonthDto }) {
  if (data.previousChange === null) return null;
  return (
    <section
      aria-labelledby="previous-change-title"
      className="rounded-xl border border-primary/40 bg-accent p-4 text-accent-foreground"
    >
      <h3 id="previous-change-title" className="text-xs font-normal">
        Mudança decidida em {monthLabel(shiftMonth(data.month, -1)).toLowerCase()}
      </h3>
      <p className="mt-1 text-sm font-medium break-words whitespace-pre-line">
        {data.previousChange}
      </p>
    </section>
  );
}

export function EvidenceCard({
  data,
  habits,
  onChanged,
}: {
  readonly data: ProgressMonthDto;
  readonly habits: readonly HabitMonthItemDto[];
  readonly onChanged: () => void;
}) {
  const isCurrent = data.month === data.today.slice(0, 7);
  const lastDay = habits[0]?.days.at(-1)?.date ?? data.today;
  const [habitId, setHabitId] = useState(habits[0]?.id ?? '');
  const [date, setDate] = useState(isCurrent ? data.today : lastDay);
  const [text, setText] = useState('');
  const action = useHabitAction(onChanged);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run((key) => progressApi.addEvidence({ habitId, date, text }, key)))
      setText('');
  }

  return (
    <section
      aria-labelledby="evidence-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="evidence-title" className="text-base font-semibold">
        O esforço deu resultado?
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Registre uma prova por hábito: nota, gravação, teste de nível, carga.
      </p>
      {data.evidence.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {data.evidence.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-3 py-2">
              <p className="min-w-0 text-sm break-words">
                <span className="font-medium">{item.habitName}:</span> {item.text}
                <span className="block text-xs text-muted-foreground">
                  {item.date.split('-').reverse().join('/')}
                </span>
              </p>
              <Button
                type="button"
                variant="ghost"
                disabled={action.busy}
                aria-label={`Remover: ${item.text}`}
                onClick={() =>
                  void action.run((key) => progressApi.removeEvidence(item.id, key, item.version))
                }
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(event) => void submit(event)}
        aria-label="Nova prova de resultado"
        className="mt-3 grid gap-3 sm:grid-cols-2"
      >
        <label className="text-xs text-muted-foreground">
          Hábito
          <select
            className={FIELD_CLASS}
            value={habitId}
            onChange={(event) => setHabitId(event.target.value)}
          >
            {habits.map((habit) => (
              <option key={habit.id} value={habit.id}>
                {habit.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Data
          <input
            type="date"
            required
            className={FIELD_CLASS}
            min={`${data.month}-01`}
            max={isCurrent ? data.today : lastDay}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label className="text-xs text-muted-foreground sm:col-span-2">
          Resultado
          <input
            className={FIELD_CLASS}
            required
            maxLength={200}
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <Button type="submit" variant="outline" disabled={action.busy} className="sm:w-fit">
          Registrar resultado
        </Button>
      </form>
      <FormError message={action.error} />
    </section>
  );
}

const REVIEW_FIELDS = [
  { key: 'worked', label: 'O que funcionou' },
  { key: 'hindered', label: 'O que atrapalhou' },
  { key: 'change', label: 'Uma mudança para o próximo mês' },
] as const;

export function MonthReview({
  month,
  review,
  onChanged,
}: {
  readonly month: string;
  readonly review: MonthReviewDto | null;
  readonly onChanged: () => void;
}) {
  const [draft, setDraft] = useState({
    worked: review?.worked ?? '',
    hindered: review?.hindered ?? '',
    change: review?.change ?? '',
  });
  const [saved, setSaved] = useState(false);
  const action = useHabitAction(onChanged);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(await action.run((key) => progressApi.saveReview(month, draft, key, review?.version)));
  }

  return (
    <section
      aria-labelledby="month-review-title"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h3 id="month-review-title" className="text-base font-semibold">
        Sua revisão
      </h3>
      <form
        onSubmit={(event) => void submit(event)}
        aria-label="Revisão do mês"
        className="mt-3 space-y-3"
      >
        {REVIEW_FIELDS.map(({ key, label }) => (
          <label key={key} className="block text-xs text-muted-foreground">
            {label}
            <textarea
              className={TEXTAREA_CLASS}
              maxLength={600}
              value={draft[key]}
              onChange={(event) => {
                setSaved(false);
                setDraft({ ...draft, [key]: event.target.value });
              }}
            />
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Salvando…' : 'Salvar revisão'}
          </Button>
          <span role="status" className="text-xs text-muted-foreground">
            {saved ? 'Revisão salva.' : ''}
          </span>
        </div>
        <FormError message={action.error} />
      </form>
    </section>
  );
}
