import { useRef, useState, type FormEvent } from 'react';
import { newIdempotencyKey } from '@/lib/idempotency';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { observationsApi } from '@/lib/api';
import { loadQuickInput, warmQuickInput } from '@/features/today/load-quick-input';
import type { QuickObservationDraft } from '@/features/today/model';
import { OBSERVATION_KINDS } from './kinds';

interface ObservationQuickCaptureProps {
  readonly today: string;
  readonly timezone: string;
  readonly tasks: readonly { readonly id: string; readonly title: string }[];
  readonly onCreated: () => void;
}

const FIELD_CLASS = 'mt-1 min-h-11 w-full rounded-md border border-border bg-background px-3';
const LINK_CLASS =
  'inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm text-foreground hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Captura rápida pelo contrato existente de observações: sem segundo armazenamento. */
export function ObservationQuickCapture({
  today,
  timezone,
  tasks,
  onCreated,
}: ObservationQuickCaptureProps) {
  const [draft, setDraft] = useState<QuickObservationDraft>({
    kind: 'executed',
    title: '',
    content: '',
    relatedTaskId: '',
    confidence: '',
  });
  // Instante da tentativa: só muda com o rascunho, para o reenvio ter o mesmo conteúdo.
  const observedAt = useRef<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof QuickObservationDraft>(
    key: K,
    value: QuickObservationDraft[K],
  ): void {
    observedAt.current = null;
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const { buildQuickObservationInput } = await loadQuickInput();
      const parsed = buildQuickObservationInput(
        draft,
        timezone,
        (observedAt.current ??= new Date()),
      );
      if (!parsed.ok) {
        setError(`Observação não registrada: ${parsed.error}`);
        return;
      }
      await observationsApi.create(parsed.value, newIdempotencyKey());
      observedAt.current = null;
      setDraft({
        kind: 'executed',
        title: '',
        content: '',
        relatedTaskId: '',
        confidence: '',
      });
      setMessage('Observação registrada com a data local da conta. O Cockpit foi atualizado.');
      onCreated();
    } catch (cause: unknown) {
      setError(errorMessage(cause, 'Não foi possível registrar a observação.'));
    } finally {
      setBusy(false);
    }
  }

  const kindHelp = OBSERVATION_KINDS.find((option) => option.value === draft.kind)?.help ?? '';

  return (
    <div className="space-y-3" onFocus={warmQuickInput}>
      <div aria-live="polite">
        {message !== null && (
          <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
            {message}
          </p>
        )}
        {error !== null && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}
      </div>

      <form
        aria-label="Registrar observação rápida"
        onSubmit={(event) => void submit(event)}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2"
      >
        <label className="block text-sm">
          <span className="text-muted-foreground">Tipo de registro</span>
          <select
            value={draft.kind}
            onChange={(event) =>
              update('kind', event.target.value as QuickObservationDraft['kind'])
            }
            className={FIELD_CLASS}
          >
            {OBSERVATION_KINDS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-muted-foreground">{kindHelp}</span>
        </label>
        <label className="block text-sm">
          <span className="text-muted-foreground">Tarefa relacionada (opcional)</span>
          <select
            value={draft.relatedTaskId}
            onChange={(event) => update('relatedTaskId', event.target.value)}
            className={FIELD_CLASS}
          >
            <option value="">Sem tarefa relacionada</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="text-muted-foreground">Título do registro</span>
          <input
            required
            maxLength={200}
            value={draft.title}
            onChange={(event) => update('title', event.target.value)}
            className={FIELD_CLASS}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="text-muted-foreground">Detalhe ou evidência (opcional)</span>
          <textarea
            maxLength={5000}
            rows={2}
            value={draft.content}
            onChange={(event) => update('content', event.target.value)}
            className={`${FIELD_CLASS} py-2`}
          />
        </label>
        {draft.kind === 'inference' && (
          <label className="block text-sm">
            <span className="text-muted-foreground">
              Confiança de 0 a 1 (obrigatória para inferência)
            </span>
            <input
              required
              type="number"
              min={0}
              max={1}
              step={0.05}
              inputMode="decimal"
              value={draft.confidence}
              onChange={(event) => update('confidence', event.target.value)}
              className={FIELD_CLASS}
            />
          </label>
        )}
        <p className="text-[11px] leading-relaxed text-muted-foreground sm:col-span-2">
          Registro de hoje ({today}) no fuso {timezone}. Fatos, resultados e inferências ficam
          separados por tipo; o histórico completo permite correção versionada.
        </p>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit" disabled={busy} className="min-h-11">
            <Icon name="arrow" size={16} />
            Registrar observação
          </Button>
          <Link className={LINK_CLASS} to="/observacoes">
            Abrir histórico de observações
          </Link>
        </div>
      </form>
    </div>
  );
}
