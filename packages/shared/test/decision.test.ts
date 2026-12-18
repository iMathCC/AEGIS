import { describe, expect, it } from 'vitest';
import {
  decisionAlertDtoSchema,
  decisionAlertMutationSchema,
  decisionAlertsQuerySchema,
  decisionDashboardDtoSchema,
  decisionListQuerySchema,
  decisionNextActionDtoSchema,
  decisionRecommendationDtoSchema,
  decisionReviewDtoSchema,
  decisionReviewQuerySchema,
  decisionPeriodQuerySchema,
} from '../src/index.js';

const PERIOD = { from: '2026-11-16', to: '2026-11-22' };
const PREVIOUS_PERIOD = { from: '2026-11-09', to: '2026-11-15' };

function explanation() {
  return {
    identified: 'Aumento identificado',
    dataUsed: [],
    calculation: 'Soma dos valores do período',
    missing: [],
    period: PERIOD,
    algorithmVersion: 'decision-explanation-v1',
    confidence: 0.8,
    cannotConclude: '',
    limitations: [],
    sources: [],
  };
}

function alert() {
  return {
    id: 'alert-1',
    type: 'spending_increase',
    severity: 'attention',
    area: 'finance',
    title: 'Gastos acima da média',
    reason: 'Valor acima do esperado',
    detectedAt: '2026-11-22T12:00:00.000Z',
    state: 'open',
    stateVersion: 1,
    ruleVersion: 'decision-rule-v1',
    entityId: null,
    declaredPriority: null,
    sources: [],
    evidence: [],
    explanation: explanation(),
    href: null,
  };
}

function recommendation() {
  return {
    id: 'recommendation-1',
    alertId: 'alert-1',
    title: 'Revisar gastos',
    description: 'Comparar despesas da semana',
    reason: 'As despesas cresceram',
    expectedImpact: 'Entender o aumento',
    urgency: 'soon',
    effortMinutes: 15,
    sources: [],
    confidence: 0.7,
    score: 10,
    declaredPriority: null,
    suggestedPriority: 3,
    limitations: [],
    nextAction: 'Abrir o painel financeiro',
    explanation: explanation(),
    algorithmVersion: 'decision-recommendation-v1',
  };
}

function nextAction() {
  return {
    id: 'next-action-1',
    kind: 'task',
    title: 'Revisar gastos',
    why: 'Necessário para entender o alerta',
    goalId: null,
    projectId: null,
    expectedImpact: 'Diagnóstico do aumento',
    effortMinutes: null,
    blockers: [],
    sources: [],
    confidence: 0.6,
    explanation: explanation(),
    algorithmVersion: 'decision-next-action-v1',
  };
}

const FACTS = {
  goalsActive: 0,
  goalsCompleted: 0,
  strategicGoals: 0,
  projectsActive: 0,
  projectsCompleted: 0,
  tasksOpen: 0,
  tasksOverdue: 0,
  tasksBlocked: 0,
  tasksCompleted: 0,
  cycleObjectives: 0,
  weeklyReviewCount: 0,
  quarterlyReviewCount: 0,
  importBatches: 0,
  financeExpenseCents: 0,
  financeExpenses: 0,
  healthObservations: 0,
  trainingObservations: 0,
  readingObservations: 0,
  timeObservations: 0,
  timeMinutes: 0,
  studySessions: 0,
  studyMinutes: 0,
  capacityWeeklyMinutes: null,
  capacityContingencyPercent: null,
  activeCycleId: null,
  activeCycleName: null,
  linkedReadingMaterials: 0,
};

function dashboard() {
  return {
    date: '2026-11-22',
    generatedAt: '2026-11-22T12:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    periods: {
      comparison: 'week',
      label: 'Semana atual',
      current: PERIOD,
      previous: PREVIOUS_PERIOD,
      currentDays: 7,
      previousDays: 7,
      equivalent: true,
      algorithmVersion: 'decision-periods-v1',
    },
    areas: [],
    facts: FACTS,
    sufficiency: {},
    comparisons: [],
    planningExecution: {
      period: PERIOD,
      timezone: 'America/Sao_Paulo',
      items: [],
      limitations: [],
      algorithmVersion: 'planning-execution-v1',
    },
    longitudinalIndicators: [],
    humanFeedback: {
      accepted: 0,
      rejected: 0,
      deferred: 0,
      total: 0,
      period: PERIOD,
      note: 'Decisão humana registrada; não equivale a resultado observado.',
      limitations: [],
      algorithmVersion: 'human-feedback-v1',
    },
    alerts: [],
    recommendations: [],
    nextAction: nextAction(),
    crossDomainSummary: [],
    algorithms: {},
    limitations: [],
  };
}

function review() {
  return {
    kind: 'weekly',
    period: PERIOD,
    previous: PREVIOUS_PERIOD,
    sections: [],
    comparisons: [],
    persistedSnapshot: false,
    limitations: [],
    explanation: explanation(),
    algorithmVersion: 'decision-review-v1',
  };
}

describe('contratos de decisão', () => {
  it('valida comparação, datas e chaves desconhecidas nas consultas de período', () => {
    expect(decisionPeriodQuerySchema.safeParse({}).success).toBe(true);
    expect(decisionPeriodQuerySchema.safeParse({ comparison: 'week' }).success).toBe(true);
    expect(decisionPeriodQuerySchema.safeParse({ ...PERIOD }).success).toBe(true);
    expect(decisionPeriodQuerySchema.safeParse({ comparison: 'year' }).success).toBe(false);
    expect(decisionPeriodQuerySchema.safeParse({ from: PERIOD.from }).success).toBe(false);
    expect(decisionPeriodQuerySchema.safeParse({ to: PERIOD.to }).success).toBe(false);
    expect(decisionPeriodQuerySchema.safeParse({ from: PERIOD.to, to: PERIOD.from }).success).toBe(
      false,
    );
    expect(decisionPeriodQuerySchema.safeParse({ from: '2026-02-30', to: PERIOD.to }).success).toBe(
      false,
    );
    expect(decisionPeriodQuerySchema.safeParse({ ...PERIOD, extra: true }).success).toBe(false);
  });

  it('limita paginação e cursor nas consultas de alertas e listas', () => {
    expect(decisionAlertsQuerySchema.safeParse({}).data).toMatchObject({ limit: 50 });
    expect(decisionAlertsQuerySchema.safeParse({ limit: '10' }).data).toMatchObject({ limit: 10 });
    expect(decisionAlertsQuerySchema.safeParse({ limit: 1 }).success).toBe(true);
    expect(decisionAlertsQuerySchema.safeParse({ limit: 200 }).success).toBe(true);
    expect(decisionAlertsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(decisionAlertsQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(decisionAlertsQuerySchema.safeParse({ cursor: 'x'.repeat(256) }).success).toBe(true);
    expect(decisionAlertsQuerySchema.safeParse({ cursor: 'x'.repeat(257) }).success).toBe(false);
    expect(decisionAlertsQuerySchema.safeParse({ offset: 10 }).success).toBe(false);
    expect(
      decisionAlertsQuerySchema.safeParse({ severity: 'critical', state: 'acknowledged' }).success,
    ).toBe(true);
    expect(decisionAlertsQuerySchema.safeParse({ severity: 'unknown' }).success).toBe(false);
    expect(decisionAlertsQuerySchema.safeParse({ state: 'pending' }).success).toBe(false);
    expect(decisionAlertsQuerySchema.safeParse({ comparison: 'year' }).success).toBe(false);
    expect(decisionAlertsQuerySchema.safeParse({ from: PERIOD.from }).success).toBe(false);
    expect(decisionListQuerySchema.safeParse({}).data).toMatchObject({ limit: 50 });
    expect(decisionListQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(decisionListQuerySchema.safeParse({ cursor: 'x'.repeat(257) }).success).toBe(false);
    expect(decisionListQuerySchema.safeParse({ area: 'finance' }).success).toBe(false);
    // Os refinamentos do período precisam sobreviver ao extend das consultas paginadas.
    expect(decisionAlertsQuerySchema.safeParse({ from: PERIOD.to, to: PERIOD.from }).success).toBe(
      false,
    );
    expect(decisionListQuerySchema.safeParse({ from: PERIOD.from }).success).toBe(false);
  });

  it('exige kind e rejeita paginação na consulta de revisão', () => {
    expect(decisionReviewQuerySchema.safeParse({}).success).toBe(false);
    expect(decisionReviewQuerySchema.safeParse({ kind: 'weekly' }).success).toBe(true);
    expect(decisionReviewQuerySchema.safeParse({ kind: 'monthly', ...PERIOD }).success).toBe(true);
    expect(decisionReviewQuerySchema.safeParse({ kind: 'daily' }).success).toBe(false);
    expect(
      decisionReviewQuerySchema.safeParse({ kind: 'weekly', comparison: 'year' }).success,
    ).toBe(false);
    expect(decisionReviewQuerySchema.safeParse({ kind: 'weekly', limit: 10 }).success).toBe(false);
    expect(decisionReviewQuerySchema.safeParse({ kind: 'weekly', extra: true }).success).toBe(
      false,
    );
    expect(decisionReviewQuerySchema.safeParse({ kind: 'weekly', from: PERIOD.from }).success).toBe(
      false,
    );
    expect(
      decisionReviewQuerySchema.safeParse({ kind: 'weekly', from: PERIOD.to, to: PERIOD.from })
        .success,
    ).toBe(false);
  });

  it('aceita painel mínimo e aplica allowlist no envelope e nos objetos aninhados', () => {
    expect(decisionDashboardDtoSchema.safeParse(dashboard()).success).toBe(true);
    expect(decisionDashboardDtoSchema.safeParse({ ...dashboard(), extra: true }).success).toBe(
      false,
    );
    expect(
      decisionDashboardDtoSchema.safeParse({ ...dashboard(), facts: { ...FACTS, extra: 1 } })
        .success,
    ).toBe(false);
    expect(
      decisionDashboardDtoSchema.safeParse({
        ...dashboard(),
        nextAction: { ...nextAction(), extra: 1 },
      }).success,
    ).toBe(false);
    expect(
      decisionDashboardDtoSchema.safeParse({
        ...dashboard(),
        nextAction: { ...nextAction(), explanation: { ...explanation(), extra: 1 } },
      }).success,
    ).toBe(false);
    expect(
      decisionDashboardDtoSchema.safeParse({
        ...dashboard(),
        alerts: [{ ...alert(), severity: 'warning' }],
      }).success,
    ).toBe(false);
  });

  it('valida alertas, recomendações e próximas ações com allowlist', () => {
    expect(decisionAlertDtoSchema.safeParse(alert()).success).toBe(true);
    expect(decisionRecommendationDtoSchema.safeParse(recommendation()).success).toBe(true);
    expect(decisionNextActionDtoSchema.safeParse(nextAction()).success).toBe(true);
    expect(decisionAlertDtoSchema.safeParse({ ...alert(), extra: true }).success).toBe(false);
    expect(
      decisionRecommendationDtoSchema.safeParse({ ...recommendation(), extra: true }).success,
    ).toBe(false);
    expect(decisionNextActionDtoSchema.safeParse({ ...nextAction(), extra: true }).success).toBe(
      false,
    );
    expect(
      decisionAlertDtoSchema.safeParse({
        ...alert(),
        evidence: [{ label: 'Gasto', value: '100', extra: true }],
      }).success,
    ).toBe(false);
  });

  it('rejeita severidade, estado e confiança inválidos', () => {
    expect(decisionAlertDtoSchema.safeParse({ ...alert(), severity: 'warning' }).success).toBe(
      false,
    );
    expect(decisionAlertDtoSchema.safeParse({ ...alert(), state: 'pending' }).success).toBe(false);
    expect(
      decisionRecommendationDtoSchema.safeParse({ ...recommendation(), confidence: 1.1 }).success,
    ).toBe(false);
    expect(
      decisionNextActionDtoSchema.safeParse({ ...nextAction(), confidence: -0.1 }).success,
    ).toBe(false);
    expect(
      decisionAlertDtoSchema.safeParse({
        ...alert(),
        explanation: { ...explanation(), confidence: 2 },
      }).success,
    ).toBe(false);
  });

  it('aceita revisão mínima e rejeita campos extras ou kind inválido', () => {
    expect(decisionReviewDtoSchema.safeParse(review()).success).toBe(true);
    expect(decisionReviewDtoSchema.safeParse({ ...review(), extra: true }).success).toBe(false);
    expect(decisionReviewDtoSchema.safeParse({ ...review(), kind: 'daily' }).success).toBe(false);
    expect(
      decisionReviewDtoSchema.safeParse({
        ...review(),
        sections: [
          {
            title: 'Resumo',
            items: [{ label: 'Gasto', value: '100', kind: 'observed', sources: [], extra: true }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('exige versão positiva e rejeita extras na mutação de alerta', () => {
    expect(decisionAlertMutationSchema.safeParse({ version: 1 }).success).toBe(true);
    expect(decisionAlertMutationSchema.safeParse({}).success).toBe(false);
    expect(decisionAlertMutationSchema.safeParse({ version: 0 }).success).toBe(false);
    expect(decisionAlertMutationSchema.safeParse({ version: -1 }).success).toBe(false);
    expect(decisionAlertMutationSchema.safeParse({ version: 1.5 }).success).toBe(false);
    expect(decisionAlertMutationSchema.safeParse({ version: 1_000_001 }).success).toBe(false);
    expect(decisionAlertMutationSchema.safeParse({ version: 1, extra: true }).success).toBe(false);
  });
});
