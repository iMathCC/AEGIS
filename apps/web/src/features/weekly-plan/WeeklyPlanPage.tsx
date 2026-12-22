import { useState } from 'react';
import type { WeeklyPlanDto } from '@personal-os/shared';
import { ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/features/planning/ui';
import {
  MAX_WEEKLY_ITEMS,
  STATE_LABELS,
  addCandidate,
  draftFromItems,
  formatDuration,
  isDirty,
  moveItem,
  plannedMinutes,
  removeItem,
  type DraftItem,
} from './draft';
import { saveWeeklyPlan, useWeeklyPlan, weeklyPlanError } from './use-weekly-plan';

function shiftWeek(weekStart: string, days: number): string {
  const date = new Date(`${weekStart}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const CAPACITY_TEXT: Record<WeeklyPlanDto['capacity']['status'], string> = {
  within: 'Dentro da capacidade informada.',
  over: 'Acima da capacidade semanal informada.',
  unknown: 'Sem base completa para comparar com a capacidade (faltam estimativas ou capacidade).',
};

export function WeeklyPlanPage() {
  const [offsetWeek, setOffsetWeek] = useState<string | undefined>(undefined);
  const [currentWeek, setCurrentWeek] = useState<string | null>(null);
  const state = useWeeklyPlan(offsetWeek);
  // O aviso de "salvo" vive aqui: o editor é remontado quando a versão do plano muda.
  const [notice, setNotice] = useState<string | null>(null);

  // A primeira resposta sem `weekStart` define a semana corrente do fuso da conta
  // (ajuste de estado durante a renderização, sem efeito).
  if (offsetWeek === undefined && state.data !== null && currentWeek !== state.data.weekStart) {
    setCurrentWeek(state.data.weekStart);
  }

  if (state.status === 'loading' && state.data === null) {
    return <LoadingPanel label="Carregando a semana…" />;
  }
  if (state.status === 'error' || state.data === null) {
    return (
      <ErrorPanel
        title="Não foi possível carregar a semana"
        message={state.error ?? 'Erro desconhecido.'}
        onRetry={state.reload}
      />
    );
  }

  const data = state.data;
  const editable = currentWeek === null || data.weekStart >= currentWeek;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Planejamento"
        title={`Semana de ${data.weekStart} a ${data.weekEnd}`}
        description="Escolha de 1 a 5 prioridades da semana. Elas aparecem no Cockpit e entram na revisão semanal, que compara o planejado com o executado."
      />
      <nav aria-label="Navegar entre semanas" className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setOffsetWeek(shiftWeek(data.weekStart, -7))}>
          Semana anterior
        </Button>
        <Button variant="outline" onClick={() => setOffsetWeek(undefined)}>
          Semana atual
        </Button>
        <Button variant="outline" onClick={() => setOffsetWeek(shiftWeek(data.weekStart, 7))}>
          Próxima semana
        </Button>
      </nav>
      {/* `key` reinicia o rascunho quando a semana ou a versão salva muda. */}
      <WeekEditor
        key={`${data.weekStart}:${data.plan?.version ?? 0}`}
        data={data}
        editable={editable}
        notice={notice}
        onNotice={setNotice}
        onSaved={state.reload}
      />
    </div>
  );
}

function WeekEditor({
  data,
  editable,
  notice,
  onNotice,
  onSaved,
}: {
  data: WeeklyPlanDto;
  editable: boolean;
  notice: string | null;
  onNotice: (text: string | null) => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<DraftItem[]>(() => draftFromItems(data.items));
  const [intention, setIntention] = useState(data.plan?.intention ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error'; text: string } | null>(null);

  const dirty = isDirty(draft, data.items, intention, data.plan?.intention ?? null);
  const totals = plannedMinutes(draft);
  const chosen = new Set(draft.map((item) => item.taskId));
  const candidates = data.candidates.filter((candidate) => !chosen.has(candidate.taskId));

  async function save(): Promise<void> {
    setBusy(true);
    setMessage(null);
    onNotice(null);
    try {
      await saveWeeklyPlan(
        {
          weekStart: data.weekStart,
          taskIds: draft.map((item) => item.taskId),
          intention: intention.trim() === '' ? null : intention.trim(),
        },
        data.plan?.version,
      );
      onNotice('Plano da semana salvo.');
      onSaved();
    } catch (error) {
      setMessage({ kind: 'error', text: weeklyPlanError(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="week-chosen" className="rounded-xl border bg-card p-5">
        <h3 id="week-chosen" className="text-base font-semibold">
          Prioridades escolhidas ({draft.length}/{MAX_WEEKLY_ITEMS})
        </h3>
        {!editable ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Semana encerrada: somente leitura. O plano não pode ser alterado retroativamente.
          </p>
        ) : null}
        {draft.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Nenhuma prioridade escolhida. Adicione tarefas abertas na lista ao lado.
          </p>
        ) : (
          <ol className="mt-3 space-y-2">
            {draft.map((item, index) => (
              <li key={item.taskId} className="rounded-lg border p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">
                    {index + 1}. {item.title}
                  </p>
                  <span className="text-xs text-muted-foreground">
                    {STATE_LABELS[item.state] ?? item.state}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Prioridade {item.priority}
                  {item.dueDate ? ` · prazo ${item.dueDate}` : ''}
                  {item.estimateMinutes !== null
                    ? ` · ${formatDuration(item.estimateMinutes)}`
                    : ' · sem estimativa'}
                </p>
                {editable ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={index === 0 || busy}
                      aria-label={`Subir ${item.title}`}
                      onClick={() => setDraft(moveItem(draft, item.taskId, -1))}
                    >
                      Subir
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={index === draft.length - 1 || busy}
                      aria-label={`Descer ${item.title}`}
                      onClick={() => setDraft(moveItem(draft, item.taskId, 1))}
                    >
                      Descer
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      aria-label={`Remover ${item.title}`}
                      onClick={() => setDraft(removeItem(draft, item.taskId))}
                    >
                      Remover
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        )}

        <p className="mt-4 text-sm">
          Estimado: {formatDuration(totals.minutes)}
          {totals.missing > 0 ? ` (+${totals.missing} sem estimativa)` : ''}
          {data.capacity.weeklyMinutes !== null
            ? ` · capacidade ${formatDuration(data.capacity.weeklyMinutes)}`
            : ' · capacidade não informada'}
        </p>
        <p className="text-xs text-muted-foreground">{CAPACITY_TEXT[data.capacity.status]}</p>

        {editable ? (
          <div className="mt-4 space-y-3">
            <label className="block text-sm font-medium" htmlFor="week-intention">
              Intenção da semana (opcional)
            </label>
            <textarea
              id="week-intention"
              className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
              maxLength={500}
              value={intention}
              onChange={(event) => setIntention(event.target.value)}
            />
            <Button disabled={busy || !dirty || draft.length === 0} onClick={() => void save()}>
              {busy
                ? 'Salvando…'
                : data.plan === null
                  ? 'Salvar plano da semana'
                  : 'Salvar alterações'}
            </Button>
            {draft.length === 0 && data.plan !== null ? (
              <p className="text-xs text-muted-foreground">
                Um plano precisa de ao menos 1 prioridade; não é possível salvá-lo vazio.
              </p>
            ) : null}
          </div>
        ) : null}
        <p role="status" aria-live="polite" className="mt-3 text-sm">
          {notice}
        </p>
        {message?.kind === 'error' ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {message.text}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="week-candidates" className="rounded-xl border bg-card p-5">
        <h3 id="week-candidates" className="text-base font-semibold">
          Tarefas candidatas
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">{data.limitations[0]}</p>
        {candidates.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Nenhuma tarefa aberta disponível. Crie tarefas em Tarefas ou na captura rápida.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {candidates.map((candidate) => (
              <li key={candidate.taskId} className="rounded-lg border p-3 text-sm">
                <p className="font-medium">{candidate.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {candidate.reasons.join(' · ')}
                  {candidate.dueDate ? ` · prazo ${candidate.dueDate}` : ''}
                  {candidate.estimateMinutes !== null
                    ? ` · ${formatDuration(candidate.estimateMinutes)}`
                    : ''}
                </p>
                {editable ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    disabled={draft.length >= MAX_WEEKLY_ITEMS || busy}
                    aria-label={`Adicionar ${candidate.title}`}
                    onClick={() => setDraft(addCandidate(draft, candidate))}
                  >
                    Adicionar
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
