import { useState, type FormEvent } from 'react';
import type { ReadingMaterialDto, ReadingNoteDto, ReadingSessionDto } from '@personal-os/shared';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS, TEXTAREA_CLASS } from '@/features/planning/fields';
import { localDateString } from '@/features/finance/money';
import { ALL_TIME, loadAllRecords } from '@/features/life/load-all';
import { failureMessage, formatMinutes, useLifeResource } from '@/features/life/shared-helpers';
import { lifeApi } from '@/lib/api';
import { ReviewAndGoal } from './ReviewAndGoal';
import { loadReviewData } from './review-data';
import {
  estimatedFinish,
  materialProgress,
  orderShelf,
  readingPace,
  suggestsFinished,
  type ReadingStatus,
} from './shelf';

const STATUS_LABEL: Record<ReadingStatus, string> = {
  planned: 'Quero ler',
  reading: 'Lendo',
  paused: 'Pausado',
  finished: 'Concluído',
};

const KIND_LABEL = { book: 'Livro', article: 'Artigo', material: 'Material' } as const;
const formatDate = (date: string) => date.split('-').reverse().join('/');

export function Shelf({ onChanged }: { readonly onChanged: () => void }) {
  const state = useLifeResource(async (signal) => {
    const [materials, sessions, notes] = await Promise.all([
      loadAllRecords('reading_materials', ALL_TIME, signal),
      loadAllRecords('reading_sessions', ALL_TIME, signal),
      loadAllRecords('reading_notes', ALL_TIME, signal),
    ]);
    const review = await loadReviewData(signal);
    return { materials, sessions, notes, review };
  }, []);

  if (state.data === null) {
    if (state.status === 'error')
      return (
        <ErrorPanel
          title="Não foi possível carregar a estante"
          message={state.error ?? 'Tente novamente.'}
          onRetry={state.reload}
        />
      );
    return <LoadingPanel label="Carregando a estante…" />;
  }
  const { materials, sessions, notes, review } = state.data;
  const refresh = () => {
    state.reload();
    onChanged();
  };
  const today = localDateString(new Date());
  const pace = readingPace(sessions, today);
  const ordered = orderShelf(materials, (m) => materialProgress(m, sessions));

  return (
    <div className="space-y-6">
      <ReviewAndGoal
        notes={notes}
        sessions={sessions}
        review={review}
        today={today}
        onChanged={refresh}
      />
      <AddMaterial onSaved={refresh} />
      {materials.length === 0 ? (
        <EmptyState
          title="Sua estante está vazia"
          description="Adicione um livro, artigo ou material acima para começar a registrar a leitura."
        />
      ) : (
        <>
          <QuickReading materials={materials} onSaved={refresh} />
          {pace !== null && (
            <p className="text-sm text-muted-foreground">
              Ritmo dos últimos 28 dias: {Math.round(pace.pagesPerWeek)} páginas por semana (
              {pace.sessions} sessões com páginas informadas).
            </p>
          )}
          <ul className="grid gap-4 lg:grid-cols-2">
            {ordered.map((material) => (
              <MaterialCard
                key={material.id}
                material={material}
                sessions={sessions}
                notes={notes.filter((note) => note.materialId === material.id)}
                pace={pace}
                today={today}
                onChanged={refresh}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function AddMaterial({ onSaved }: { readonly onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [kind, setKind] = useState<'book' | 'article' | 'material'>('book');
  const [pages, setPages] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const total = pages.trim() === '' ? null : Number(pages.trim());
    if (title.trim() === '') return setError('Informe o título.');
    if (total !== null && (!Number.isInteger(total) || total < 1 || total > 20000))
      return setError('Páginas deve ser um número inteiro entre 1 e 20000 (ou deixe em branco).');
    setBusy(true);
    setError(null);
    try {
      await lifeApi.create(
        'reading_materials',
        {
          title: title.trim(),
          author: author.trim() === '' ? null : author.trim(),
          kind,
          status: 'reading',
          totalPages: total,
        },
        crypto.randomUUID(),
      );
      setTitle('');
      setAuthor('');
      setPages('');
      setOpen(false);
      onSaved();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button type="button" onClick={() => setOpen(true)}>
        Adicionar à estante
      </Button>
    );
  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label="Adicionar material"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground sm:col-span-2">
          Título
          <input
            className={FIELD_CLASS}
            maxLength={300}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Autor (opcional)
          <input
            className={FIELD_CLASS}
            maxLength={200}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Tipo
          <select
            className={FIELD_CLASS}
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            {Object.entries(KIND_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Total de páginas (opcional)
          <input
            className={FIELD_CLASS}
            inputMode="numeric"
            value={pages}
            onChange={(e) => setPages(e.target.value)}
          />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar material'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function QuickReading({
  materials,
  onSaved,
}: {
  readonly materials: readonly ReadingMaterialDto[];
  readonly onSaved: () => void;
}) {
  const candidates = materials.filter((m) => m.status === 'reading' || m.status === 'planned');
  const [materialId, setMaterialId] = useState(candidates[0]?.id ?? materials[0]?.id ?? '');
  const [pages, setPages] = useState('');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(() => localDateString(new Date()));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [key, setKey] = useState<string | null>(null);

  const parse = (text: string, max: number): number | null | undefined => {
    if (text.trim() === '') return null;
    const value = Number(text.trim());
    return Number.isInteger(value) && value >= 1 && value <= max ? value : undefined;
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const pagesRead = parse(pages, 20000);
    const mins = parse(minutes, 1440);
    if (pagesRead === undefined || mins === undefined)
      return setMessage({
        ok: false,
        text: 'Use números inteiros positivos em páginas e minutos.',
      });
    if (pagesRead === null && mins === null)
      return setMessage({ ok: false, text: 'Informe as páginas lidas ou os minutos.' });
    setBusy(true);
    setMessage(null);
    const idempotencyKey = key ?? crypto.randomUUID();
    setKey(idempotencyKey);
    try {
      await lifeApi.create(
        'reading_sessions',
        { materialId, date, pagesRead, minutes: mins },
        idempotencyKey,
      );
      setKey(null);
      setPages('');
      setMinutes('');
      setMessage({ ok: true, text: 'Leitura registrada.' });
      onSaved();
    } catch (cause) {
      setMessage({ ok: false, text: failureMessage(cause) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label="Registrar leitura"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h3 className="font-semibold">Registrar leitura</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs text-muted-foreground lg:col-span-2">
          Material
          <select
            className={FIELD_CLASS}
            value={materialId}
            onChange={(e) => {
              setMaterialId(e.target.value);
              setKey(null);
            }}
          >
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Páginas lidas
          <input
            className={FIELD_CLASS}
            inputMode="numeric"
            value={pages}
            onChange={(e) => {
              setPages(e.target.value);
              setKey(null);
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Minutos
          <input
            className={FIELD_CLASS}
            inputMode="numeric"
            value={minutes}
            onChange={(e) => {
              setMinutes(e.target.value);
              setKey(null);
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Data
          <input
            type="date"
            className={FIELD_CLASS}
            value={date}
            max={localDateString(new Date())}
            onChange={(e) => {
              setDate(e.target.value);
              setKey(null);
            }}
          />
        </label>
      </div>
      <Button type="submit" disabled={busy || materialId === ''}>
        {busy ? 'Salvando…' : 'Registrar'}
      </Button>
      <p
        role="status"
        className={`text-sm ${message?.ok === false ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {message?.text ?? ''}
      </p>
    </form>
  );
}

/** Mesmo texto na tela e no nome acessível: comando de voz depende disso. */
function statusActionLabel(target: ReadingStatus, current: ReadingStatus): string {
  if (target === 'paused') return 'Pausar';
  if (target !== 'reading') return 'Concluir';
  return current === 'finished' ? 'Reabrir' : 'Ler agora';
}

function MaterialCard({
  material,
  sessions,
  notes,
  pace,
  today,
  onChanged,
}: {
  readonly material: ReadingMaterialDto;
  readonly sessions: readonly ReadingSessionDto[];
  readonly notes: readonly ReadingNoteDto[];
  readonly pace: ReturnType<typeof readingPace>;
  readonly today: string;
  readonly onChanged: () => void;
}) {
  const progress = materialProgress(material, sessions);
  const finish = estimatedFinish(material, progress, pace, today);
  const [noteOpen, setNoteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const percent = progress.ratio === null ? null : Math.round(progress.ratio * 100);

  async function setStatus(status: ReadingStatus) {
    setBusy(true);
    setError(null);
    try {
      await lifeApi.correct(
        'reading_materials',
        material.id,
        // A data da conclusão define em que mês e trimestre o livro conta.
        { status, finishedOn: status === 'finished' ? today : null },
        crypto.randomUUID(),
        material.version,
      );
      onChanged();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const actions: ReadingStatus[] =
    material.status === 'reading' ? ['paused', 'finished'] : ['reading'];

  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{material.title}</h3>
          <p className="text-xs text-muted-foreground">
            {KIND_LABEL[material.kind]}
            {material.author !== null ? ` · ${material.author}` : ''}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs">
          {STATUS_LABEL[material.status]}
        </span>
      </div>

      {percent === null ? (
        <p className="mt-3 text-sm">
          {progress.pagesRead} página(s) lidas · total de páginas não informado
        </p>
      ) : (
        <>
          <div
            className="mt-3 h-2 rounded bg-muted"
            role="progressbar"
            aria-label={`${material.title}: ${percent}% lido`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-2 rounded bg-primary" style={{ width: `${Math.max(percent, 2)}%` }} />
          </div>
          <p className="mt-1 text-sm tabular-nums">
            {progress.pagesRead} de {material.totalPages} páginas · {percent}%
          </p>
        </>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        {progress.sessions} sessão(ões)
        {progress.minutes > 0 ? ` · ${formatMinutes(progress.minutes)}` : ''}
        {progress.lastDate !== null
          ? ` · última em ${formatDate(progress.lastDate)}`
          : ' · ainda sem leitura registrada'}
        {finish !== null ? ` · no ritmo atual termina por volta de ${formatDate(finish)}` : ''}
      </p>
      {progress.overTotal && (
        <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
          As páginas registradas passam do total informado. Confira os números.
        </p>
      )}
      {suggestsFinished(material, progress) && (
        <p className="mt-2 text-sm">
          Você leu todas as páginas.{' '}
          <button
            type="button"
            className="underline"
            disabled={busy}
            onClick={() => void setStatus('finished')}
          >
            Marcar como concluído
          </button>
        </p>
      )}

      {notes.length > 0 && (
        <ul
          className="mt-3 space-y-1 border-t border-border pt-3"
          aria-label={`Notas de ${material.title}`}
        >
          {notes.slice(0, 3).map((note) => (
            <li key={note.id} className="text-xs">
              <span className="text-muted-foreground">
                {formatDate(note.date)} · {note.kind === 'learning' ? 'Aprendizado' : 'Nota'}:
              </span>{' '}
              {note.content}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {actions.map((status) => {
          const label = statusActionLabel(status, material.status);
          return (
            <Button
              key={status}
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void setStatus(status)}
              aria-label={`${label} ${material.title}`}
            >
              {label}
            </Button>
          );
        })}
        <Button type="button" variant="outline" onClick={() => setNoteOpen((v) => !v)}>
          {noteOpen ? 'Fechar nota' : 'Anotar'}
        </Button>
      </div>
      {noteOpen && (
        <NoteForm
          materialId={material.id}
          title={material.title}
          onSaved={() => {
            setNoteOpen(false);
            onChanged();
          }}
        />
      )}
      {error !== null && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}

function NoteForm({
  materialId,
  title,
  onSaved,
}: {
  readonly materialId: string;
  readonly title: string;
  readonly onSaved: () => void;
}) {
  const [kind, setKind] = useState<'note' | 'learning'>('learning');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (content.trim() === '') return setError('Escreva a nota.');
    setBusy(true);
    setError(null);
    try {
      await lifeApi.create(
        'reading_notes',
        { materialId, kind, date: localDateString(new Date()), content: content.trim() },
        crypto.randomUUID(),
      );
      onSaved();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label={`Nova nota de ${title}`}
      className="mt-3 space-y-2"
    >
      <select
        className={FIELD_CLASS}
        aria-label="Tipo da nota"
        value={kind}
        onChange={(e) => setKind(e.target.value as typeof kind)}
      >
        <option value="learning">Aprendizado</option>
        <option value="note">Nota</option>
      </select>
      <textarea
        className={TEXTAREA_CLASS}
        aria-label="Conteúdo da nota"
        maxLength={4000}
        value={content}
        onChange={(e) => setContent(e.target.value)}
      />
      <Button type="submit" disabled={busy}>
        {busy ? 'Salvando…' : 'Salvar nota'}
      </Button>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
