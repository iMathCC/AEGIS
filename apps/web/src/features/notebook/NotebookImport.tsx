import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { TEXTAREA_CLASS, FIELD_CLASS } from '@/features/planning/fields';
import { failureMessage, formatMinutes } from '@/features/life/shared-helpers';
import { formatHealthValue, healthLabel } from './health-metrics';
import { AEGIS_TRAINING_PROMPT } from './aegis-format';
import { parseNotebook } from './parse';
import type { NotebookEntry, ParseResult } from './types';
import {
  ensureHealthMetrics,
  isSavable,
  replaceEntry,
  saveEntry,
  type CurrentRecord,
  type SaveOutcome,
} from './save';
import { localDateString } from '@/features/finance/money';

interface Row {
  readonly id: number;
  readonly entry: NotebookEntry;
  readonly include: boolean;
  /** O caderno não trazia a duração: o campo fica visível enquanto a linha não é salva. */
  readonly asksDuration: boolean;
  readonly result: 'saved' | 'duplicate' | string | null;
  /** Já existe um registro diferente para o mesmo dia: a troca depende do usuário. */
  readonly current?: CurrentRecord;
}

function outcomeChange(outcome: SaveOutcome): Partial<Row> {
  if (outcome.status === 'different') {
    const { current } = outcome;
    return {
      result: `já existe um registro diferente nesse dia (${current.description}).`,
      current,
      include: false,
    };
  }
  return {
    result: outcome.status === 'failed' ? outcome.message : outcome.status,
    include: false,
  };
}

function describeEntry(entry: NotebookEntry): string {
  if (entry.kind === 'health')
    return `${healthLabel(entry.key)}: ${formatHealthValue(entry.key, entry.value)}`;
  const parts = [entry.activityType];
  if (entry.durationMinutes !== null) parts.push(formatMinutes(entry.durationMinutes));
  if (entry.distanceMeters !== null)
    parts.push(`${entry.distanceMeters / 1000} km`.replace('.', ','));
  if (entry.volume !== null) parts.push(`volume ${entry.volume} kg·rep`);
  if (entry.intensity !== null) parts.push(`esforço ${entry.intensity}/10`);
  return parts.join(' · ');
}

const formatDate = (date: string): string => date.split('-').reverse().join('/');

export function NotebookImport({
  scope,
  onSaved,
}: {
  /** Mostra exemplos e filtra o que a tela aceita registrar. */
  readonly scope: 'training' | 'health';
  readonly onSaved: () => void;
}) {
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const example =
    scope === 'training'
      ? '22/12 - Supino 4x10 60kg, Remada 3x12 40kg, 50min\nCorrida 5km 30min'
      : '22/12 - Peso 72,5; Dormi 7h30; Água 2L; Humor 4/5\nPassos 8500';

  function interpret() {
    const result = parseNotebook(text, localDateString(new Date()));
    setParsed(result);
    setError(null);
    setRows(
      result.entries.map((entry, id) => ({
        id,
        entry,
        // Leitura incerta começa desmarcada: marcar é a confirmação.
        include: isSavable(entry) && entry.doubts.length === 0,
        asksDuration: entry.kind === 'training' && entry.durationMinutes === null,
        result: null,
      })),
    );
  }

  function patch(id: number, change: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }

  function setDuration(id: number, value: string) {
    setRows((current) =>
      current.map((row) => {
        if (row.id !== id || row.entry.kind !== 'training') return row;
        const minutes = /^\d{1,4}$/.test(value.trim()) ? Number(value.trim()) : null;
        const entry = { ...row.entry, durationMinutes: minutes };
        // Marca só quando a duração torna a linha salvável; depois, a escolha é do usuário.
        const include = isSavable(row.entry) ? row.include : entry.doubts.length === 0;
        return { ...row, entry, include: isSavable(entry) && include };
      }),
    );
  }

  const selected = rows.filter((row) => row.include && row.result === null && isSavable(row.entry));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const healthKeys = selected.flatMap((row) =>
        row.entry.kind === 'health' ? [row.entry.key] : [],
      );
      const metrics =
        healthKeys.length === 0 ? new Map<string, string>() : await ensureHealthMetrics(healthKeys);
      let anySaved = false;
      for (const row of selected) {
        const outcome = await saveEntry(row.entry, metrics, crypto.randomUUID());
        if (outcome.status === 'saved') anySaved = true;
        patch(row.id, outcomeChange(outcome));
      }
      if (anySaved) onSaved();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function replace(row: Row) {
    if (row.current === undefined) return;
    setBusy(true);
    const outcome = await replaceEntry(row.entry, row.current, crypto.randomUUID());
    setRows((all) =>
      all.map(({ current, ...item }) =>
        item.id === row.id || current === undefined
          ? { ...item, ...(item.id === row.id ? outcomeChange(outcome) : {}) }
          : { ...item, current },
      ),
    );
    if (outcome.status === 'saved') onSaved();
    setBusy(false);
  }

  const done = rows.length > 0 && rows.every((row) => row.result !== null || !row.include);

  return (
    <section
      className="rounded-xl border border-border bg-card p-5"
      aria-label="Registrar do caderno"
    >
      <h2 className="text-lg font-semibold">Registrar do caderno</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Digite ou cole as anotações como estão no caderno. Eu interpreto, você confere e confirma;
        nada é salvo sem a sua confirmação.
      </p>
      {scope === 'training' && <PhotoViaAi />}
      <label className="mt-3 block text-xs text-muted-foreground">
        Anotações do caderno
        <textarea
          className={TEXTAREA_CLASS}
          value={text}
          rows={5}
          maxLength={20000}
          placeholder={example}
          onChange={(event) => {
            setText(event.target.value);
            setParsed(null);
            setRows([]);
          }}
        />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" onClick={interpret} disabled={text.trim() === '' || busy}>
          Interpretar
        </Button>
      </div>

      {parsed !== null && (
        <div className="mt-5 space-y-4" aria-live="polite">
          {rows.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Não encontrei nenhum registro reconhecível. Veja os exemplos no campo acima.
            </p>
          )}
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="py-3 text-sm">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 size-5"
                    checked={row.include}
                    disabled={row.result !== null || !isSavable(row.entry)}
                    onChange={(event) => patch(row.id, { include: event.target.checked })}
                    aria-label={`Incluir ${describeEntry(row.entry)}`}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{describeEntry(row.entry)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(row.entry.date)} · “{row.entry.sourceText}”
                    </span>
                  </span>
                </label>
                {row.asksDuration && row.result === null && (
                  <label className="mt-2 ml-8 block text-xs text-muted-foreground">
                    Duração (minutos)
                    <input
                      className={`${FIELD_CLASS} max-w-40`}
                      inputMode="numeric"
                      disabled={busy}
                      onChange={(event) => setDuration(row.id, event.target.value)}
                    />
                  </label>
                )}
                {row.result === null && row.entry.doubts.length > 0 && (
                  <div className="mt-1 ml-8 text-xs text-amber-700 dark:text-amber-400">
                    {row.entry.doubts.map((doubt) => (
                      <p key={doubt}>{doubt}</p>
                    ))}
                    <p className="font-medium">
                      Está certo? Marque a caixa para confirmar, ou ajuste o texto e interprete de
                      novo.
                    </p>
                  </div>
                )}
                {row.entry.warnings.map((warning) => (
                  <p key={warning} className="mt-1 ml-8 text-xs text-amber-600 dark:text-amber-400">
                    {warning}
                  </p>
                ))}
                {row.result !== null && (
                  <p
                    className={`mt-1 ml-8 text-xs ${row.result === 'saved' ? 'text-primary' : row.result === 'duplicate' ? 'text-muted-foreground' : 'text-destructive'}`}
                    role="status"
                  >
                    {row.result === 'saved'
                      ? 'Salvo.'
                      : row.result === 'duplicate'
                        ? 'Já estava registrado; nada foi duplicado.'
                        : `Não salvo: ${row.result}`}
                  </p>
                )}
                {row.current !== undefined && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 ml-8"
                    disabled={busy}
                    onClick={() => void replace(row)}
                  >
                    Substituir pelo valor do caderno
                  </Button>
                )}
              </li>
            ))}
          </ul>

          {parsed.unrecognized.length > 0 && (
            <div className="rounded-lg border border-dashed border-border p-3">
              <p className="text-sm font-medium">Não entendi ({parsed.unrecognized.length})</p>
              <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">
                {parsed.unrecognized.map((item, index) => (
                  <li key={`${item.date}-${index}`}>
                    {formatDate(item.date)}: “{item.text}”
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">
                Esses trechos não serão salvos. Ajuste o texto acima e interprete de novo.
              </p>
            </div>
          )}

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                disabled={busy || selected.length === 0}
                onClick={() => void save()}
              >
                {busy ? 'Salvando…' : `Salvar ${selected.length} registro(s)`}
              </Button>
              {done && <span className="text-xs text-muted-foreground">Concluído.</span>}
            </div>
          )}
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Passo a passo para transformar a foto do caderno em texto usando uma IA externa de sua escolha. */
function PhotoViaAi() {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(AEGIS_TRAINING_PROMPT);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
  }
  return (
    <details className="mt-3 rounded-lg border border-border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Tenho uma foto do caderno</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Copie as instruções abaixo e cole em uma conversa de IA (por exemplo, o Gemini).</li>
        <li>Envie a foto do caderno nessa conversa. A foto sai do app por sua decisão.</li>
        <li>Copie a resposta (o bloco que começa com AEGIS-TREINO) e cole no campo abaixo.</li>
        <li>Clique em Interpretar e confira com o caderno. Avisos amarelos pedem atenção.</li>
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => void copy()}>
          Copiar instruções para a IA
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {copied === 'ok' ? 'Instruções copiadas.' : null}
          {copied === 'fail' ? 'Não consegui copiar; selecione o texto abaixo.' : null}
        </span>
      </div>
      {copied === 'fail' && (
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">
          {AEGIS_TRAINING_PROMPT}
        </pre>
      )}
    </details>
  );
}
