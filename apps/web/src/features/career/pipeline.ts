import { shift } from '@/features/insights/insights';

/** Pipeline de oportunidades: agrupamento e alertas determinísticos, só com o que foi informado. */
export const OPPORTUNITY_STAGE_LABEL = {
  interesse: 'Interesse',
  candidatado: 'Candidatado',
  entrevista: 'Entrevista',
  proposta: 'Proposta',
  encerrada: 'Encerrada',
} as const;
export type OpportunityStage = keyof typeof OPPORTUNITY_STAGE_LABEL;

export interface OpportunityLike {
  readonly stage: OpportunityStage;
  readonly appliedOn: string | null;
  readonly nextStepOn: string | null;
}

export type Attention = 'overdue' | 'soon' | 'stale' | null;

/** Atrasada (próximo passo vencido), próxima (até 3 dias) ou parada (candidatada há 14+ dias sem passo). */
export function attentionFor(item: OpportunityLike, today: string): Attention {
  if (item.stage === 'encerrada') return null;
  if (item.nextStepOn !== null) {
    if (item.nextStepOn < today) return 'overdue';
    if (item.nextStepOn <= shift(today, 3)) return 'soon';
    return null;
  }
  if (
    item.stage === 'candidatado' &&
    item.appliedOn !== null &&
    item.appliedOn <= shift(today, -14)
  )
    return 'stale';
  return null;
}

const ORDER: Record<OpportunityStage, number> = {
  proposta: 0,
  entrevista: 1,
  candidatado: 2,
  interesse: 3,
  encerrada: 4,
};

/** Ativas primeiro (mais avançadas antes), depois por próximo passo mais próximo; encerradas por último. */
export function orderPipeline<T extends OpportunityLike>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const byStage = ORDER[a.stage] - ORDER[b.stage];
    if (byStage !== 0) return byStage;
    return (a.nextStepOn ?? '9999').localeCompare(b.nextStepOn ?? '9999');
  });
}
