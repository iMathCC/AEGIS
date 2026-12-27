import { attentionFor, type OpportunityLike } from '@/features/career/pipeline';
import { BACKUP_REMINDER_DAYS } from '@/features/settings/backup-reminder';
import { dueNotes, type NoteLike, type ReviewState } from '@/features/reading/review';

/**
 * Sinais das áreas da vida para o dia (`life-today-v1`): só fatos já registrados, sem inferência.
 * Cada sinal leva ao lugar onde se resolve. Sem sinais, a seção diz que não há pendência.
 */
export const LIFE_TODAY_VERSION = 'life-today-v1';

export interface LifeSignal {
  readonly id: string;
  readonly text: string;
  readonly to: string;
  readonly tone: 'alert' | 'info';
}

interface BudgetLike {
  readonly level: 'ok' | 'warning' | 'over';
  readonly atRisk: boolean;
}

export interface LifeTodayInput {
  readonly today: string;
  readonly notes: readonly NoteLike[];
  readonly reviewStates: ReadonlyMap<string, ReviewState>;
  readonly opportunities: readonly OpportunityLike[];
  readonly budgets: readonly BudgetLike[];
  /** Dias desde a última exportação completa; `null` = nunca. Omitido: não avaliar. */
  readonly backupAgeDays?: number | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function lifeSignals(input: LifeTodayInput): LifeSignal[] {
  const signals: LifeSignal[] = [];
  const over = input.budgets.filter((b) => b.level === 'over').length;
  const risk = input.budgets.filter(
    (b) => b.level !== 'over' && (b.level === 'warning' || b.atRisk),
  ).length;
  if (over > 0)
    signals.push({
      id: 'budget-over',
      text: `${plural(over, 'orçamento estourado', 'orçamentos estourados')} neste mês`,
      to: '/financas',
      tone: 'alert',
    });
  if (risk > 0)
    signals.push({
      id: 'budget-risk',
      text: `${plural(risk, 'orçamento perto do limite', 'orçamentos perto do limite')}`,
      to: '/financas',
      tone: 'info',
    });
  const attention = input.opportunities.filter((o) => {
    const a = attentionFor(o, input.today);
    return a === 'overdue' || a === 'soon';
  }).length;
  if (attention > 0)
    signals.push({
      id: 'career-next',
      text: `${plural(attention, 'oportunidade com próximo passo', 'oportunidades com próximo passo')} vencido ou em até 3 dias`,
      to: '/carreira',
      tone: 'alert',
    });
  const due = dueNotes(input.notes, input.reviewStates, input.today).length;
  if (due > 0)
    signals.push({
      id: 'reading-review',
      text: `${plural(due, 'nota de leitura para revisar', 'notas de leitura para revisar')}`,
      to: '/conhecimento',
      tone: 'info',
    });
  if (
    input.backupAgeDays !== undefined &&
    (input.backupAgeDays === null || input.backupAgeDays >= BACKUP_REMINDER_DAYS)
  )
    signals.push({
      id: 'backup',
      text:
        input.backupAgeDays === null
          ? 'Você ainda não exportou um backup neste aparelho'
          : `Último backup há ${input.backupAgeDays} dias`,
      to: '/configuracoes',
      tone: 'info',
    });
  return signals;
}
