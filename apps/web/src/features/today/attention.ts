import type { WeeklyPlanDto } from '@personal-os/shared';

export type AttentionSeverity = 'high' | 'medium' | 'low';

export interface AttentionItem {
  readonly id: string;
  readonly severity: AttentionSeverity;
  readonly title: string;
  readonly detail: string;
  /** Rota interna que resolve o item. */
  readonly href: string;
  readonly actionLabel: string;
}

export interface AttentionInput {
  /** `null` = leitura ainda indisponível: nada é afirmado sobre o que não se sabe. */
  readonly signals: {
    readonly overdueTasks: number;
    readonly blockedTasks: number;
    readonly dueToday: number;
  } | null;
  readonly weeklyPlan: Pick<WeeklyPlanDto, 'plan' | 'progress' | 'capacity'> | null;
  readonly stalledProjects: number;
  /** Segunda=1 … domingo=7 (data local da conta). */
  readonly isoWeekday: number;
}

const SEVERITY_ORDER: Record<AttentionSeverity, number> = { high: 0, medium: 1, low: 2 };

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * Regras explícitas e determinísticas do bloco "Atenção". Cada item aponta para o
 * lugar onde se resolve. Ordenação: severidade e, dentro dela, a ordem das regras.
 */
export function deriveAttention(input: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  const { signals, weeklyPlan } = input;

  if (signals !== null && signals.overdueTasks > 0) {
    items.push({
      id: 'overdue',
      severity: 'high',
      title: plural(signals.overdueTasks, 'tarefa atrasada', 'tarefas atrasadas'),
      detail: 'O prazo já passou. Conclua, reagende ou cancele para o plano refletir a realidade.',
      href: '/tarefas',
      actionLabel: 'Ver tarefas',
    });
  }

  if (weeklyPlan !== null) {
    if (weeklyPlan.plan === null) {
      items.push({
        id: 'week-unplanned',
        severity: input.isoWeekday <= 3 ? 'high' : 'medium',
        title: 'Semana sem plano',
        detail: 'Escolha de 1 a 5 prioridades para acompanhar o que importa nesta semana.',
        href: '/planejamento/semana',
        actionLabel: 'Planejar a semana',
      });
    } else {
      if (weeklyPlan.capacity.status === 'over') {
        items.push({
          id: 'capacity-over',
          severity: 'medium',
          title: 'Plano acima da capacidade',
          detail: `${weeklyPlan.capacity.plannedMinutes} min planejados para ${weeklyPlan.capacity.weeklyMinutes ?? 0} min disponíveis. Remova uma prioridade ou ajuste a capacidade.`,
          href: '/planejamento/semana',
          actionLabel: 'Ajustar plano',
        });
      }
      if (weeklyPlan.progress.blocked > 0) {
        items.push({
          id: 'week-blocked',
          severity: 'medium',
          title: plural(
            weeklyPlan.progress.blocked,
            'prioridade da semana bloqueada',
            'prioridades da semana bloqueadas',
          ),
          detail: 'Há dependência não resolvida. Desbloqueie ou troque a prioridade.',
          href: '/planejamento/semana',
          actionLabel: 'Ver plano',
        });
      }
    }
  }

  if (signals !== null && signals.blockedTasks > 0) {
    items.push({
      id: 'blocked',
      severity: 'medium',
      title: plural(signals.blockedTasks, 'tarefa bloqueada', 'tarefas bloqueadas'),
      detail: 'Dependências não resolvidas impedem o avanço.',
      href: '/execucao',
      actionLabel: 'Ver execução',
    });
  }

  if (input.stalledProjects > 0) {
    items.push({
      id: 'stalled-projects',
      severity: 'low',
      title: plural(input.stalledProjects, 'projeto parado', 'projetos parados'),
      detail: 'Sem atividade recente. Defina a próxima tarefa ou pause o projeto.',
      href: '/projetos',
      actionLabel: 'Ver projetos',
    });
  }

  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.item.severity] - SEVERITY_ORDER[b.item.severity] || a.index - b.index,
    )
    .map((entry) => entry.item);
}

/** Dia da semana ISO (1–7) de uma data local `YYYY-MM-DD`, sem depender do fuso do navegador. */
export function isoWeekdayOf(localDate: string): number {
  const day = new Date(`${localDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}
