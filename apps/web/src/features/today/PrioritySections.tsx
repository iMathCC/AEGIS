import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { safeInternalHref, type PriorityItem } from './model';
import { ACTION_CLASS } from './styles';
import type { QuickTaskActionsController } from './use-today';

interface PriorityActionsProps {
  readonly item: PriorityItem;
  readonly actions: QuickTaskActionsController;
  readonly today: string;
}

/** Ações rápidas de uma prioridade que é tarefa; as demais só têm o link de abrir. */
function PriorityActions({ item, actions, today }: PriorityActionsProps) {
  const { taskId, version, taskStatus } = item;
  if (taskId === null) return null;
  if (version === null) {
    return (
      <span className="self-center text-[11px] text-muted-foreground">
        Versão indisponível: use o módulo de tarefas.
      </span>
    );
  }
  if (taskStatus === 'completed' || taskStatus === 'cancelled') return null;
  const options = [
    ...(taskStatus === 'todo'
      ? [{ label: 'Iniciar', run: () => actions.start(taskId, version) }]
      : []),
    { label: 'Concluir', run: () => actions.complete(taskId, version) },
    { label: 'Adiar 1 dia', run: () => actions.postpone(taskId, version, today) },
  ];
  return options.map(({ label, run }) => (
    <Button
      key={label}
      type="button"
      variant="outline"
      className="min-h-11"
      disabled={actions.busy}
      onClick={() => void run()}
    >
      {label}
    </Button>
  ));
}

interface NextActionSectionProps {
  readonly nextAction: PriorityItem | null;
  readonly actions: QuickTaskActionsController;
  readonly today: string;
}

export function NextActionSection({ nextAction, actions, today }: NextActionSectionProps) {
  return (
    <section aria-labelledby="today-next-action-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id="today-next-action-title" className="text-base font-semibold">
            Agora: próxima ação recomendada
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Sugestão explicável baseada em dados disponíveis. Você decide o que fazer; nada é
            executado automaticamente.
          </p>
        </div>
        <Link className={ACTION_CLASS} to="/inteligencia/decisoes">
          Ver decisões
        </Link>
      </div>
      {nextAction === null ? (
        <div className="mt-4 rounded-xl border border-border bg-card p-4">
          <p className="text-sm font-medium">Sem recomendação automática no momento</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Não encontrei evidência suficiente para priorizar uma ação específica. Você pode
            escolher manualmente uma tarefa, registrar uma atividade ou revisar seus objetivos.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link className={ACTION_CLASS} to="/tarefas">
              Abrir tarefas
            </Link>
            <Link className={ACTION_CLASS} to="/objetivos">
              Abrir objetivos
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <p className="text-[11px] font-semibold tracking-[0.12em] text-primary uppercase">
            Sugestão principal
          </p>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-base font-medium">{nextAction.title}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{nextAction.source}</p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
              {nextAction.declaredPriority !== null && (
                <span>Declarada: {nextAction.declaredPriority}</span>
              )}
              {nextAction.calculatedScore !== null && (
                <span>Pontuação calculada: {nextAction.calculatedScore}</span>
              )}
            </div>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{nextAction.detail}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link className={ACTION_CLASS} to={safeInternalHref(nextAction.href, '/execucao')}>
              Abrir
              <Icon name="arrow" size={15} />
            </Link>
            <PriorityActions item={nextAction} actions={actions} today={today} />
          </div>
        </div>
      )}
    </section>
  );
}

interface OtherPrioritiesProps {
  readonly items: readonly PriorityItem[];
  readonly hasNextAction: boolean;
  readonly actions: QuickTaskActionsController;
  readonly today: string;
}

export function OtherPriorities({ items, hasNextAction, actions, today }: OtherPrioritiesProps) {
  return (
    <section aria-labelledby="today-priorities-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id="today-priorities-title" className="text-base font-semibold">
            Outras prioridades e sinais
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Itens adicionais com origem explícita. Prioridade declarada e pontuação calculada são
            campos distintos.
          </p>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {hasNextAction
            ? 'Sem outras prioridades além da sugestão principal.'
            : 'Nenhum sinal adicional no momento.'}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{item.source}</p>
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  {item.declaredPriority !== null && (
                    <span>Declarada: {item.declaredPriority}</span>
                  )}
                  {item.calculatedScore !== null && (
                    <span>Pontuação calculada: {item.calculatedScore}</span>
                  )}
                </div>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link className={ACTION_CLASS} to={safeInternalHref(item.href, '/execucao')}>
                  Abrir
                  <Icon name="arrow" size={15} />
                </Link>
                <PriorityActions item={item} actions={actions} today={today} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
