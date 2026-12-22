import { useState, type FormEvent } from 'react';
import { Opportunities } from './Opportunities';
import type { AccountSummary } from '@/features/auth/use-session';
import type { PersonalObservationDto } from '@personal-os/shared';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS, TEXTAREA_CLASS } from '@/features/planning/fields';
import { localDateString } from '@/features/finance/money';
import { PageHeader } from '@/features/life/shared';
import { failureMessage, useLifeResource } from '@/features/life/shared-helpers';
import { observationsApi, studiesApi } from '@/lib/api';
import {
  buildResumeText,
  daysSinceLast,
  groupByYear,
  impactText,
  monthYear,
  type AchievementLike,
} from './resume';
import { observedAtForLocalDate } from './time';

type Achievement = PersonalObservationDto & AchievementLike;

const KIND_LABEL = {
  executed: 'Realização',
  confirmed_result: 'Resultado confirmado',
} as const;

async function loadCareer(signal: AbortSignal) {
  const areas = await studiesApi.areas(signal);
  const career = areas.find((area) => area.key === 'career');
  if (career === undefined) return { areaId: null, items: [] as Achievement[] };
  const items: Achievement[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const result = await observationsApi.list(
      {
        areaId: career.id,
        status: 'active',
        limit: 200,
        ...(cursor === undefined ? {} : { cursor }),
      },
      signal,
    );
    for (const item of result.items) {
      if (item.kind === 'executed' || item.kind === 'confirmed_result') {
        items.push({ ...item, kind: item.kind } as Achievement);
      }
    }
    if (result.nextCursor === undefined) break;
    cursor = result.nextCursor;
  }
  return { areaId: career.id, items };
}

export function CareerPage({ account }: { readonly account: AccountSummary }) {
  const state = useLifeResource(loadCareer, []);
  const today = localDateString(new Date());

  if (state.data === null) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Áreas da vida · carreira"
          title="Carreira"
          description="Registre o que você entrega e consegue, e transforme isso em texto para currículo."
        />
        {state.status === 'error' ? (
          <ErrorPanel
            title="Não foi possível carregar a carreira"
            message={state.error ?? 'Tente novamente.'}
            onRetry={state.reload}
          />
        ) : (
          <LoadingPanel label="Carregando suas conquistas…" />
        )}
      </div>
    );
  }
  const { areaId, items } = state.data;
  const since = daysSinceLast(items, today);
  const groups = groupByYear(items);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Áreas da vida · carreira"
        title="Carreira"
        description="Registre o que você entrega e consegue, com resultado e impacto, e transforme isso em texto para currículo. Tudo escrito por você; nada é inventado."
      />
      {areaId === null ? (
        <ErrorPanel
          title="Área de carreira indisponível"
          message="A área 'Carreira' não foi encontrada na conta."
        />
      ) : (
        <AchievementForm areaId={areaId} timezone={account.user.timezone} onSaved={state.reload} />
      )}

      <p className="text-sm text-muted-foreground">
        {since === null
          ? 'Nenhuma conquista registrada ainda. Anote a primeira: o que fez e qual foi o resultado.'
          : since === 0
            ? 'Última conquista registrada hoje.'
            : `Última conquista registrada há ${since} dia(s). Anotar enquanto está fresco facilita o currículo e a avaliação anual.`}
      </p>

      <Opportunities />

      {items.length === 0 ? (
        <EmptyState
          title="Seu diário de conquistas está vazio"
          description="Registre realizações e resultados confirmados (feedback, métrica, reconhecimento)."
        />
      ) : (
        <>
          <ResumeExport items={items} />
          {groups.map(([year, list]) => (
            <section key={year} aria-label={`Conquistas de ${year}`}>
              <h2 className="text-lg font-semibold">{year}</h2>
              <ul className="mt-3 space-y-3">
                {list.map((item) => (
                  <AchievementCard
                    key={item.id}
                    item={item}
                    timezone={account.user.timezone}
                    onChanged={state.reload}
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function AchievementForm({
  areaId,
  timezone,
  onSaved,
}: {
  readonly areaId: string;
  readonly timezone: string;
  readonly onSaved: () => void;
}) {
  const [kind, setKind] = useState<keyof typeof KIND_LABEL>('executed');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [date, setDate] = useState(() => localDateString(new Date()));
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [key, setKey] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const valueNum = value.trim() === '' ? null : Number(value.trim().replace(',', '.'));
    if (title.trim() === '') return setMessage({ ok: false, text: 'Dê um título à conquista.' });
    if (valueNum !== null && !Number.isFinite(valueNum))
      return setMessage({ ok: false, text: 'O impacto deve ser um número (ex.: 30).' });
    setBusy(true);
    setMessage(null);
    const idempotencyKey = key ?? crypto.randomUUID();
    setKey(idempotencyKey);
    try {
      await observationsApi.create(
        {
          areaId,
          kind,
          title: title.trim(),
          content: content.trim() === '' ? null : content.trim(),
          observedAt: observedAtForLocalDate(date, timezone),
          timezone,
          valueNum,
          unit: valueNum === null || unit.trim() === '' ? null : unit.trim(),
        },
        idempotencyKey,
      );
      setKey(null);
      setTitle('');
      setContent('');
      setValue('');
      setUnit('');
      setMessage({ ok: true, text: 'Conquista registrada.' });
      onSaved();
    } catch (cause) {
      setMessage({ ok: false, text: failureMessage(cause) });
    } finally {
      setBusy(false);
    }
  }

  const touch = () => setKey(null);
  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label="Registrar conquista"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h2 className="font-semibold">Registrar conquista</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground sm:col-span-2">
          Título
          <input
            className={FIELD_CLASS}
            maxLength={200}
            placeholder="Ex.: Automatizei o deploy do projeto X"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              touch();
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground sm:col-span-2">
          O que aconteceu e qual foi o resultado
          <textarea
            className={TEXTAREA_CLASS}
            maxLength={5000}
            placeholder="Situação, o que você fez e o resultado (ex.: reduzi o tempo de publicação de 40 para 5 minutos)."
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              touch();
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Tipo
          <select
            className={FIELD_CLASS}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as typeof kind);
              touch();
            }}
          >
            <option value="executed">Realização (algo que você fez)</option>
            <option value="confirmed_result">
              Resultado confirmado (feedback, métrica, reconhecimento)
            </option>
          </select>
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
              touch();
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Impacto numérico (opcional)
          <input
            className={FIELD_CLASS}
            inputMode="decimal"
            placeholder="30"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              touch();
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Unidade do impacto
          <input
            className={FIELD_CLASS}
            maxLength={32}
            placeholder="%, usuários, horas…"
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              touch();
            }}
          />
        </label>
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? 'Salvando…' : 'Registrar conquista'}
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

function AchievementCard({
  item,
  timezone,
  onChanged,
}: {
  readonly item: Achievement;
  readonly timezone: string;
  readonly onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [content, setContent] = useState(item.content ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const impact = impactText(item.valueNum, item.unit);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (title.trim() === '') return setError('O título não pode ficar vazio.');
    setBusy(true);
    setError(null);
    try {
      await observationsApi.correct(
        item.id,
        { title: title.trim(), content: content.trim() === '' ? null : content.trim(), timezone },
        crypto.randomUUID(),
        item.version,
      );
      setEditing(false);
      onChanged();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (editing)
    return (
      <li className="rounded-xl border border-border bg-card p-4">
        <form
          onSubmit={(event) => void save(event)}
          aria-label={`Corrigir ${item.title}`}
          className="space-y-2"
        >
          <input
            className={FIELD_CLASS}
            aria-label="Título"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className={TEXTAREA_CLASS}
            aria-label="Resultado"
            maxLength={5000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar correção'}
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            A versão anterior fica guardada no histórico.
          </p>
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      </li>
    );

  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{item.title}</h3>
          <p className="text-xs text-muted-foreground">
            {monthYear(item.localDate)} · {KIND_LABEL[item.kind]}
            {impact !== null ? ` · impacto: ${impact}` : ''}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => setEditing(true)}
          aria-label={`Corrigir ${item.title}`}
        >
          Corrigir
        </Button>
      </div>
      {item.content !== null && <p className="mt-2 whitespace-pre-line text-sm">{item.content}</p>}
    </li>
  );
}

function ResumeExport({ items }: { readonly items: readonly Achievement[] }) {
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const [fromYear, setFromYear] = useState('');
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const year = /^\d{4}$/.test(fromYear.trim()) ? Number(fromYear.trim()) : undefined;
  const text = buildResumeText(items, {
    confirmedOnly,
    ...(year === undefined ? {} : { fromYear: year }),
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
  }

  return (
    <section
      className="rounded-xl border border-border bg-card p-4"
      aria-label="Texto para currículo"
    >
      <h2 className="font-semibold">Texto para currículo</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Marcadores com o que você escreveu, prontos para colar. Revise antes de usar.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={confirmedOnly}
            onChange={(e) => setConfirmedOnly(e.target.checked)}
          />
          Só resultados confirmados
        </label>
        <label className="text-xs text-muted-foreground">
          A partir do ano
          <input
            className={`${FIELD_CLASS} max-w-28`}
            inputMode="numeric"
            placeholder="2024"
            value={fromYear}
            onChange={(e) => setFromYear(e.target.value)}
          />
        </label>
      </div>
      <textarea
        readOnly
        aria-label="Texto gerado"
        className={`${TEXTAREA_CLASS} mt-3 font-mono text-xs`}
        rows={Math.min(14, Math.max(4, text.split('\n').length + 1))}
        value={text === '' ? 'Nenhuma conquista com esses filtros.' : text}
      />
      <div className="mt-3 flex items-center gap-3">
        <Button type="button" disabled={text === ''} onClick={() => void copy()}>
          Copiar texto
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {copied === 'ok'
            ? 'Copiado.'
            : copied === 'fail'
              ? 'Não foi possível copiar; selecione o texto manualmente.'
              : ''}
        </span>
      </div>
    </section>
  );
}
