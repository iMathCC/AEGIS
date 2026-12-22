import { DESTINATIONS, NAVIGATION_ITEMS, type NavigationKey } from './navigation';

export interface Command {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly iconKey: NavigationKey;
  /** Rota de destino; ausente em ações que não navegam. */
  readonly path?: string;
  /** Ação especial; `capture` abre o Cockpit com o foco na captura rápida. */
  readonly action?: 'capture';
}

/** Ações primeiro, depois os destinos e, por fim, todas as páginas. */
export function buildCommands(): readonly Command[] {
  const actions: Command[] = [
    {
      id: 'action:capture',
      label: 'Nova tarefa (captura rápida)',
      hint: 'Ação',
      iconKey: 'tasks',
      action: 'capture',
    },
    {
      id: 'action:plan-week',
      label: 'Planejar a semana',
      hint: 'Ação',
      iconKey: 'weeklyPlan',
      path: '/planejamento/semana',
    },
    {
      id: 'action:daily-review',
      label: 'Encerrar o dia (revisão diária)',
      hint: 'Ação',
      iconKey: 'dailyReview',
      path: '/revisao-diaria',
    },
  ];
  const hubs: Command[] = DESTINATIONS.filter((d) => d.hub).map((d) => ({
    id: `hub:${d.id}`,
    label: d.label,
    hint: 'Destino',
    iconKey: d.iconKey,
    path: d.path,
  }));
  const pages: Command[] = NAVIGATION_ITEMS.map((item) => ({
    id: `page:${item.key}`,
    label: item.label,
    hint: 'Página',
    iconKey: item.key,
    path: item.path,
  }));
  return [...actions, ...hubs, ...pages];
}

/** Minúsculas e sem acentos: "revisao" encontra "Revisão". */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Filtra e ordena: começa com a consulta > palavra começa com a consulta > contém.
 * Consulta vazia devolve as primeiras sugestões (ações e destinos).
 */
export function filterCommands(
  commands: readonly Command[],
  query: string,
  limit = 12,
): readonly Command[] {
  const q = normalize(query);
  if (q === '') return commands.slice(0, limit);
  const scored = commands.flatMap((command) => {
    const label = normalize(command.label);
    let score: number;
    if (label.startsWith(q)) score = 0;
    else if (label.split(/[\s—()-]+/u).some((word) => word.startsWith(q))) score = 1;
    else if (label.includes(q)) score = 2;
    else return [];
    return [{ command, score }];
  });
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((entry) => entry.command);
}
