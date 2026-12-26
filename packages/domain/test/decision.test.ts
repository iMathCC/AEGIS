import { describe, expect, it } from 'vitest';
import {
  analyzeCrossDomain,
  assessDataSufficiency,
  buildDecisionRecommendations,
  buildNextBestAction,
  buildPerformanceReview,
  comparePeriodMetric,
  CROSS_DOMAIN_CATALOG,
  DECISION_ALGORITHMS,
  DECISION_PRIORITY_FORMULA,
  DECISION_SEVERITIES,
  decisionPeriods,
  detectDecisionAlerts,
  DomainError,
  MAX_DECISION_ALERTS,
  MAX_DECISION_RECOMMENDATIONS,
  MIN_CORRELATION_POINTS,
  MIN_OBSERVED_DAYS,
  NEXT_ACTION_ALGORITHM,
  type CrossDomainAnalysis,
  type CrossDomainCandidate,
  type DecisionAlert,
  type DecisionAlertInput,
  type DecisionComparison,
  type DecisionDatePeriod,
  type DecisionExplanation,
  type DecisionFacts,
  type DecisionGoal,
  type DecisionMilestone,
  type DecisionPeriods,
  type DecisionProject,
  type DecisionSeriesPoint,
  type DecisionSufficiency,
  type DecisionTask,
  type DomainErrorCode,
  type NextAction,
  type StoredAlertState,
} from '../src/index.js';

const PERIOD: DecisionDatePeriod = { from: '2026-11-16', to: '2026-11-22' };
const PREVIOUS: DecisionDatePeriod = { from: '2026-11-09', to: '2026-11-15' };
const ANALYSIS_PERIOD: DecisionDatePeriod = { from: '2026-11-15', to: '2026-11-22' };
const NOW_ISO = '2026-11-22T12:00:00.000Z';
const STALE_UPDATED_AT = '2026-10-13T12:00:00.000Z';

function expectDomainError(run: () => unknown, code: DomainErrorCode): void {
  let captured: unknown;
  try {
    run();
  } catch (error) {
    captured = error;
  }
  expect(captured).toBeInstanceOf(DomainError);
  if (captured instanceof DomainError) expect(captured.code).toBe(code);
}

function periods(overrides: Partial<DecisionPeriods> = {}): DecisionPeriods {
  return {
    comparison: 'week',
    label: 'Semana corrente',
    current: PERIOD,
    previous: PREVIOUS,
    currentDays: 7,
    previousDays: 7,
    equivalent: true,
    algorithmVersion: DECISION_ALGORITHMS.period,
    ...overrides,
  };
}

function series(values: readonly (number | null)[], from = '2026-11-15'): DecisionSeriesPoint[] {
  const startMs = Date.parse(`${from}T00:00:00.000Z`);
  return values.map((value, index) => ({
    date: new Date(startMs + index * 86_400_000).toISOString().slice(0, 10),
    value,
  }));
}

function explanation(overrides: Partial<DecisionExplanation> = {}): DecisionExplanation {
  return {
    identified: 'Evidência sintética do período',
    dataUsed: ['goals'],
    calculation: 'Regras determinísticas versionadas.',
    missing: [],
    period: PERIOD,
    algorithmVersion: DECISION_ALGORITHMS.explainability,
    confidence: 0.7,
    cannotConclude: 'Não é possível afirmar causalidade, necessidade ou desempenho.',
    limitations: [],
    sources: ['goals'],
    ...overrides,
  };
}

function sufficiency(
  status: DecisionSufficiency['status'],
  overrides: Partial<DecisionSufficiency> = {},
): DecisionSufficiency {
  return {
    status,
    observations: 6,
    observedDays: 7,
    expectedDays: 7,
    requiredObservations: 6,
    coverage: 1,
    confidence: 0.8,
    missing: [],
    limitations: [],
    sources: ['time_entries'],
    algorithmVersion: DECISION_ALGORITHMS.sufficiency,
    ...overrides,
  };
}

function candidate(overrides: Partial<CrossDomainCandidate> = {}): CrossDomainCandidate {
  return {
    id: 'study_time_vs_academic_progress',
    seriesA: series([1, 2, 3, 4, 5, 6, 7, 8]),
    seriesB: series([3, 1, 4, 2, 7, 5, 8, 6]),
    sources: ['study_sessions', 'goals'],
    missing: [],
    compatible: true,
    descriptive: 'Séries sintéticas pareadas.',
    ...overrides,
  };
}

function analysis(overrides: Partial<CrossDomainAnalysis> = {}): CrossDomainAnalysis {
  return {
    id: 'execution_time_vs_project_progress',
    label: 'Tempo registrado versus avanço de projetos',
    status: 'ok',
    sources: ['time_entries', 'projects', 'tasks'],
    period: PERIOD,
    observations: 8,
    pairedPoints: 8,
    coverage: 1,
    correlation: 0.8,
    relation: 'positive',
    descriptive: 'Séries sintéticas comparáveis.',
    confidence: 0.8,
    causality: 'not_claimed',
    explanation: explanation(),
    algorithmVersion: DECISION_ALGORITHMS.crossDomain,
    ...overrides,
  };
}

function facts(overrides: Partial<DecisionFacts> = {}): DecisionFacts {
  return {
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
    ...overrides,
  };
}

function goal(overrides: Partial<DecisionGoal> = {}): DecisionGoal {
  return {
    id: 'goal-1',
    area: 'studies',
    status: 'active',
    priority: 2,
    targetDate: null,
    manualProgress: null,
    updatedAt: '2026-11-20T12:00:00.000Z',
    declaredPriority: null,
    ...overrides,
  };
}

function project(overrides: Partial<DecisionProject> = {}): DecisionProject {
  return {
    id: 'project-1',
    status: 'active',
    priority: 'high',
    targetDate: null,
    completedAt: null,
    updatedAt: '2026-11-20T12:00:00.000Z',
    declaredPriority: null,
    ...overrides,
  };
}

function task(overrides: Partial<DecisionTask> = {}): DecisionTask {
  return {
    id: 'task-1',
    status: 'todo',
    priority: 'medium',
    projectId: null,
    goalId: null,
    dueDate: null,
    estimateMinutes: null,
    updatedAt: '2026-11-20T12:00:00.000Z',
    completedAt: null,
    dependencyIds: [],
    ...overrides,
  };
}

function milestone(overrides: Partial<DecisionMilestone> = {}): DecisionMilestone {
  return {
    id: 'milestone-1',
    projectId: null,
    status: 'pending',
    dueDate: null,
    completedAt: null,
    ...overrides,
  };
}

function alert(overrides: Partial<DecisionAlert> = {}): DecisionAlert {
  return {
    id: 'alert-1',
    type: 'GOAL_STALE_NO_PROGRESS',
    severity: 'risk',
    area: 'studies',
    title: 'Objetivo sem progresso registrado',
    reason: 'Objetivo sem atualização há 40 dias e sem progresso informado.',
    detectedAt: NOW_ISO,
    state: 'open',
    stateVersion: null,
    ruleVersion: DECISION_ALGORITHMS.earlyWarning,
    entityId: 'goal-1',
    declaredPriority: null,
    sources: ['goals'],
    evidence: [{ label: 'Dias sem atualização', value: '40' }],
    explanation: explanation(),
    href: '/objetivos',
    ...overrides,
  };
}

function alertInput(overrides: Partial<DecisionAlertInput> = {}): DecisionAlertInput {
  return {
    period: PERIOD,
    periods: periods(),
    now: NOW_ISO,
    today: '2026-11-22',
    goals: [],
    projects: [],
    tasks: [],
    milestones: [],
    facts: facts(),
    sufficiency: {},
    crossDomain: [],
    states: {},
    studyTrend: { status: 'ok', direction: 'stable', changePercent: 0, observedPoints: 8 },
    timeMinutesByProject: {},
    financeLimitCents: null,
    ...overrides,
  };
}

function comparison(overrides: Partial<DecisionComparison> = {}): DecisionComparison {
  return {
    metric: 'study_minutes',
    current: 120,
    previous: 100,
    delta: 20,
    changePercent: 20,
    status: 'ok',
    coverage: 1,
    limitations: [],
    ...overrides,
  };
}

function nextAction(overrides: Partial<NextAction> = {}): NextAction {
  return {
    taskId: 'task-1',
    taskTitle: 'Revisar plano de estudos',
    taskStatus: 'todo',
    projectId: 'project-1',
    projectTitle: 'Projeto A',
    dueDate: '2026-11-25',
    priority: 'high',
    score: 80,
    reasonCodes: ['DUE_SOON', 'HIGH_PRIORITY'],
    explanation: 'Próxima ação: tarefa disponível, prioridade high.',
    algorithmVersion: NEXT_ACTION_ALGORITHM,
    ...overrides,
  };
}

function reviewInput(
  overrides: Partial<Parameters<typeof buildPerformanceReview>[0]> = {},
): Parameters<typeof buildPerformanceReview>[0] {
  const alerts = [alert({ id: 'alert-1' })];
  return {
    kind: 'weekly',
    periods: periods(),
    facts: facts({
      tasksCompleted: 7,
      projectsActive: 2,
      studyMinutes: 180,
      cycleObjectives: 3,
      goalsCompleted: 2,
      capacityWeeklyMinutes: 600,
      timeMinutes: 420,
      activeCycleName: 'Ciclo 2026.4',
    }),
    sufficiency: {
      time: sufficiency('sufficient'),
      study: sufficiency('sufficient', { sources: ['study_sessions'] }),
    },
    crossDomain: [analysis()],
    alerts,
    recommendations: buildDecisionRecommendations({ alerts, period: PERIOD }),
    comparisons: [comparison()],
    series: { time_entries: series([10, 20, 30, 40]) },
    previousSeries: { time_entries: series([5, 10, 15, 20]) },
    persistedSnapshot: false,
    ...overrides,
  };
}

describe('motor de decisão determinística', () => {
  describe('decisionPeriods', () => {
    it('delimita a semana corrente a partir de segunda-feira e usa o dia injetado', () => {
      const result = decisionPeriods('2026-11-18', 'week');
      expect(result).toMatchObject({
        comparison: 'week',
        label: 'Semana corrente',
        current: { from: '2026-11-16', to: '2026-11-18' },
        currentDays: 3,
        algorithmVersion: DECISION_ALGORITHMS.period,
      });
      // A janela anterior replica os dias decorridos da corrente (segunda a quarta).
      expect(result.previous).toEqual({ from: '2026-11-09', to: '2026-11-11' });
      expect(result.previousDays).toBe(3);
      expect(result.equivalent).toBe(true);
    });

    it('compara o mês corrente com o mesmo intervalo de dias do mês anterior', () => {
      const result = decisionPeriods('2026-11-22', 'month');
      expect(result).toMatchObject({
        comparison: 'month',
        label: 'Mês corrente',
        current: { from: '2026-11-01', to: '2026-11-22' },
        previous: { from: '2026-10-01', to: '2026-10-22' },
        currentDays: 22,
        previousDays: 22,
        equivalent: true,
        algorithmVersion: DECISION_ALGORITHMS.period,
      });
    });

    it('compara o trimestre corrente com uma janela de igual duração', () => {
      const result = decisionPeriods('2026-11-22', 'quarter');
      expect(result).toMatchObject({
        comparison: 'quarter',
        label: 'Trimestre corrente',
        current: { from: '2026-10-01', to: '2026-11-22' },
        currentDays: 53,
        previousDays: 53,
        equivalent: true,
      });
      // O trimestre anterior começa no trimestre anterior (07), não em 11−3.
      expect(result.previous).toEqual({ from: '2026-07-01', to: '2026-08-22' });
    });

    it('aceita período explícito equivalente e ignora o modo informado', () => {
      const result = decisionPeriods('2026-11-22', 'week', {
        from: '2026-11-02',
        to: '2026-11-08',
      });
      expect(result).toMatchObject({
        comparison: 'custom',
        label: 'Período informado',
        current: { from: '2026-11-02', to: '2026-11-08' },
        previous: { from: '2026-10-26', to: '2026-11-01' },
        currentDays: 7,
        previousDays: 7,
        equivalent: true,
      });
    });

    it('rejeita datas, modos e intervalos inválidos', () => {
      expectDomainError(() => decisionPeriods('2026-02-30', 'week'), 'VALIDATION_ERROR');
      expectDomainError(() => decisionPeriods('2026-11-22', 'custom'), 'VALIDATION_ERROR');
      expectDomainError(
        () => decisionPeriods('2026-11-22', 'week', { from: '2026-11-30', to: '2026-11-20' }),
        'VALIDATION_ERROR',
      );
      expectDomainError(
        () => decisionPeriods('2026-11-22', 'week', { from: '2026-13-01', to: '2026-11-20' }),
        'VALIDATION_ERROR',
      );
      expectDomainError(
        () => decisionPeriods('2026-11-22', 'week', { from: '2025-11-01', to: '2026-11-22' }),
        'VALIDATION_ERROR',
      );
    });
  });

  describe('assessDataSufficiency', () => {
    it('marca suficiente com cobertura e fontes deduplicadas', () => {
      const result = assessDataSufficiency({
        observations: 10,
        observedDays: 7,
        expectedDays: 7,
        requiredObservations: 8,
        sources: ['time_entries', 'time_entries', 'tasks'],
        missing: [],
      });
      expect(result).toMatchObject({
        status: 'sufficient',
        observations: 10,
        observedDays: 7,
        expectedDays: 7,
        requiredObservations: 8,
        coverage: 1,
        confidence: 1,
        missing: [],
        limitations: [],
        sources: ['time_entries', 'tasks'],
        algorithmVersion: DECISION_ALGORITHMS.sufficiency,
      });
    });

    it('marca parcial, calcula cobertura e lista ausências e limitações', () => {
      const result = assessDataSufficiency({
        observations: 2,
        observedDays: 2,
        expectedDays: 7,
        requiredObservations: 6,
        sources: ['time_entries'],
        missing: ['lançamentos', 'lançamentos'],
      });
      expect(result).toMatchObject({
        status: 'partial',
        coverage: 0.286,
        confidence: 0.095,
        missing: ['lançamentos'],
        limitations: [
          `Mínimo de ${MIN_OBSERVED_DAYS} dias observados não atingido.`,
          'Ausentes: lançamentos.',
        ],
      });
    });

    it('marca insuficiente sem inventar cobertura quando não há esperado', () => {
      const zero = assessDataSufficiency({
        observations: 0,
        observedDays: 0,
        expectedDays: 7,
        requiredObservations: 6,
        sources: [],
      });
      expect(zero).toMatchObject({
        status: 'insufficient',
        coverage: 0,
        confidence: 0,
        missing: [],
      });

      const unknownExpected = assessDataSufficiency({
        observations: 6,
        observedDays: 3,
        expectedDays: 0,
        requiredObservations: 6,
        sources: ['time_entries'],
      });
      expect(unknownExpected).toMatchObject({
        status: 'sufficient',
        coverage: null,
        confidence: 1,
        limitations: [],
      });
    });

    it('rejeita contagens negativas, não finitas e obrigatórias zeradas', () => {
      const base = {
        observations: 1,
        observedDays: 1,
        expectedDays: 7,
        requiredObservations: 1,
        sources: ['time_entries'],
      };
      expectDomainError(
        () => assessDataSufficiency({ ...base, observations: -1 }),
        'VALIDATION_ERROR',
      );
      expectDomainError(
        () => assessDataSufficiency({ ...base, observedDays: Number.NaN }),
        'VALIDATION_ERROR',
      );
      expectDomainError(
        () => assessDataSufficiency({ ...base, expectedDays: -1 }),
        'VALIDATION_ERROR',
      );
      expectDomainError(
        () => assessDataSufficiency({ ...base, requiredObservations: 0 }),
        'VALIDATION_ERROR',
      );
    });
  });

  describe('analyzeCrossDomain', () => {
    it('calcula Pearson com pontos pareados e não afirma causalidade', () => {
      const input = {
        period: ANALYSIS_PERIOD,
        candidates: [candidate()],
      };
      const results = analyzeCrossDomain(input);
      expect(results).toHaveLength(CROSS_DOMAIN_CATALOG.length);
      const result = results.find((item) => item.id === 'study_time_vs_academic_progress');
      expect(result).toMatchObject({
        status: 'ok',
        observations: 8,
        pairedPoints: 8,
        coverage: 1,
        correlation: 0.762,
        relation: 'positive',
        confidence: 1,
        causality: 'not_claimed',
        sources: ['study_sessions', 'goals'],
        algorithmVersion: DECISION_ALGORITHMS.crossDomain,
      });
      expect(result?.explanation.cannotConclude).toMatch(/causalidade/i);
      expect(result?.explanation.calculation).toMatch(/Pearson/);
      expect(analyzeCrossDomain(input)).toEqual(results);
    });

    it('identifica correlação negativa e não estima r sem variância', () => {
      const negative = analyzeCrossDomain({
        period: ANALYSIS_PERIOD,
        candidates: [
          candidate({
            id: 'execution_time_vs_project_progress',
            seriesA: series([1, 2, 3, 4, 5, 6]),
            seriesB: series([60, 50, 40, 30, 20, 10]),
          }),
        ],
      });
      const negativeResult = negative.find(
        (item) => item.id === 'execution_time_vs_project_progress',
      );
      expect(negativeResult).toMatchObject({ correlation: -1, relation: 'negative', status: 'ok' });

      const flat = analyzeCrossDomain({
        period: ANALYSIS_PERIOD,
        candidates: [
          candidate({
            id: 'study_time_vs_academic_progress',
            seriesB: series([5, 5, 5, 5, 5, 5, 5, 5]),
          }),
        ],
      });
      const flatResult = flat.find((item) => item.id === 'study_time_vs_academic_progress');
      expect(flatResult).toMatchObject({ correlation: null, relation: 'not_estimated' });
    });

    it('não correlaciona séries incompatíveis, insuficientes ou ausentes', () => {
      const incompatible = analyzeCrossDomain({
        period: ANALYSIS_PERIOD,
        candidates: [candidate({ compatible: false })],
      });
      expect(incompatible[0]).toMatchObject({
        status: 'incompatible',
        correlation: null,
        relation: 'not_estimated',
        confidence: 0,
      });

      const insufficient = analyzeCrossDomain({
        period: ANALYSIS_PERIOD,
        candidates: [
          candidate({
            seriesA: series([1, 2, 3]),
            seriesB: series([2, 4, 6]),
          }),
        ],
      });
      expect(insufficient[0]).toMatchObject({
        status: 'insufficient_data',
        pairedPoints: 3,
        correlation: null,
        confidence: 0,
      });
      expect(insufficient[0]?.explanation.limitations).toContain(
        `Mínimo de ${MIN_CORRELATION_POINTS} pontos pareados não atingido.`,
      );

      const missing = analyzeCrossDomain({ period: ANALYSIS_PERIOD, candidates: [] });
      expect(missing[0]).toMatchObject({ status: 'insufficient_data', observations: 0 });
      expect(missing[0]?.explanation.missing).toEqual(['série não fornecida']);
      expect(missing[0]?.descriptive).toMatch(/indisponível/i);
    });

    it('mantém comparações descritivas sem r para catálogo sem correlação', () => {
      const results = analyzeCrossDomain({
        period: ANALYSIS_PERIOD,
        candidates: [
          candidate({
            id: 'capacity_vs_logged_time',
            seriesA: series([100, 100, 100]),
            seriesB: series([60, 70, 80]),
          }),
        ],
      });
      const result = results.find((item) => item.id === 'capacity_vs_logged_time');
      expect(result).toMatchObject({
        status: 'ok',
        pairedPoints: 3,
        correlation: null,
        relation: 'not_estimated',
      });
      expect(result?.explanation.calculation).toMatch(/Comparação descritiva/);
    });

    it('não transforma nulos em zeros nem repete datas duplicadas', () => {
      const results = analyzeCrossDomain({
        period: ANALYSIS_PERIOD,
        candidates: [
          candidate({
            seriesA: [
              { date: '2026-11-15', value: 1 },
              { date: '2026-11-15', value: 99 },
              { date: '2026-11-16', value: null },
              { date: '2026-11-17', value: 3 },
            ],
            seriesB: series([2, 5, 6]),
          }),
        ],
      });
      const result = results.find((item) => item.id === 'study_time_vs_academic_progress');
      expect(result).toMatchObject({ observations: 3, pairedPoints: 2, correlation: null });
      expect(result?.explanation.limitations).toContain(
        'Séries incompletas não são tratadas como zeros.',
      );
    });
  });

  describe('detectDecisionAlerts', () => {
    it('usa o dia local informado, não a data UTC do instante, para prazos', () => {
      const tasks = Array.from({ length: 3 }, (_, index) => ({
        id: `task-${index}`,
        status: 'todo',
        priority: 'medium' as const,
        projectId: null,
        goalId: null,
        dueDate: '2026-11-28',
        estimateMinutes: null,
        updatedAt: '2026-11-20T12:00:00.000Z',
        completedAt: null,
        dependencyIds: [],
      }));
      const base = alertInput({
        now: '2026-11-22T02:00:00.000Z',
        today: '2026-11-21',
        tasks,
      });
      expect(detectDecisionAlerts(base).map((item) => item.type)).not.toContain('DEADLINE_CLUSTER');
      expect(
        detectDecisionAlerts({ ...base, today: '2026-11-22' }).map((item) => item.type),
      ).toContain('DEADLINE_CLUSTER');
    });

    it('detecta objetivo parado com evidência, prioridade declarada e sem texto livre', () => {
      const alerts = detectDecisionAlerts(
        alertInput({
          goals: [
            goal({
              id: 'goal-stale',
              area: 'studies',
              updatedAt: STALE_UPDATED_AT,
              manualProgress: null,
              declaredPriority: 4,
            }),
          ],
        }),
      );
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({
        type: 'GOAL_STALE_NO_PROGRESS',
        severity: 'risk',
        area: 'studies',
        entityId: 'goal-stale',
        declaredPriority: 4,
        state: 'open',
        stateVersion: null,
        sources: ['goals'],
        href: '/objetivos',
        detectedAt: NOW_ISO,
        ruleVersion: DECISION_ALGORITHMS.earlyWarning,
      });
      expect(alerts[0]?.reason).toMatch(/40 dias/);
      expect(alerts[0]?.evidence).toEqual([
        { label: 'Dias sem atualização', value: '40' },
        { label: 'Progresso informado', value: 'não' },
      ]);
      expect(alerts[0]?.explanation.confidence).toBe(0.7);
      expect(alerts[0]?.explanation.cannotConclude).toMatch(/não é diagnóstico/i);

      // Progresso explicitamente zero também conta como ausência de avanço.
      expect(
        detectDecisionAlerts(
          alertInput({
            goals: [goal({ updatedAt: STALE_UPDATED_AT, manualProgress: 0 })],
          }),
        ).map((item) => item.type),
      ).toEqual(['GOAL_STALE_NO_PROGRESS']);
      expect(
        detectDecisionAlerts(
          alertInput({ goals: [goal({ updatedAt: '2026-11-01T12:00:00.000Z' })] }),
        ),
      ).toHaveLength(0);
      expect(
        detectDecisionAlerts(
          alertInput({ goals: [goal({ updatedAt: STALE_UPDATED_AT, status: 'completed' })] }),
        ),
      ).toHaveLength(0);
    });

    it('sinaliza esforço sem entrega apenas acima dos limites de tempo e idade', () => {
      const stalled = project({ id: 'project-stalled', updatedAt: '2026-11-01T12:00:00.000Z' });
      const alerts = detectDecisionAlerts(
        alertInput({
          projects: [stalled],
          timeMinutesByProject: { 'project-stalled': 300 },
        }),
      );
      expect(alerts.map((item) => item.type)).toEqual(['PROJECT_EFFORT_WITHOUT_DELIVERY']);
      expect(alerts[0]).toMatchObject({
        severity: 'attention',
        area: 'projects',
        entityId: 'project-stalled',
        sources: ['projects', 'tasks', 'time_entries'],
        href: '/projetos',
      });
      expect(alerts[0]?.evidence).toEqual([
        { label: 'Minutos registrados', value: '300' },
        { label: 'Dias sem atualização', value: '21' },
      ]);

      expect(
        detectDecisionAlerts(
          alertInput({
            projects: [stalled],
            timeMinutesByProject: { 'project-stalled': 239 },
          }),
        ),
      ).toHaveLength(0);
      expect(
        detectDecisionAlerts(
          alertInput({
            projects: [stalled],
            timeMinutesByProject: { 'project-stalled': 300 },
            tasks: [
              task({
                id: 'task-delivered',
                projectId: 'project-stalled',
                status: 'completed',
                completedAt: '2026-11-10T12:00:00.000Z',
              }),
            ],
          }),
        ),
      ).toHaveLength(0);
      expect(
        detectDecisionAlerts(
          alertInput({
            projects: [stalled],
            timeMinutesByProject: { 'project-stalled': 300 },
            tasks: [task({ id: 'task-open', projectId: 'project-stalled' })],
          }),
        ),
      ).toHaveLength(1);
      expect(
        detectDecisionAlerts(
          alertInput({
            projects: [project({ updatedAt: '2026-11-09T12:00:00.000Z' })],
            timeMinutesByProject: { 'project-1': 300 },
          }),
        ),
      ).toHaveLength(0);
    });

    it('acumula prazos vencidos e dependências somente a partir de cinco', () => {
      const overdue = Array.from({ length: 5 }, (_, index) =>
        task({ id: `overdue-${index}`, dueDate: '2026-11-20' }),
      );
      const blocked = Array.from({ length: 5 }, (_, index) =>
        task({ id: `blocked-${index}`, status: 'blocked' }),
      );
      const alerts = detectDecisionAlerts(alertInput({ tasks: [...overdue, ...blocked] }));
      expect(alerts.map((item) => item.type)).toEqual([
        'TASK_OVERDUE_ACCUMULATION',
        'TASK_BLOCKED_ACCUMULATION',
      ]);
      expect(alerts[0]).toMatchObject({ severity: 'risk', area: 'tasks', href: '/tarefas' });
      expect(alerts[0]?.reason).toMatch(/5 tarefas/);
      expect(alerts[1]).toMatchObject({ severity: 'attention', area: 'execution' });
      expect(alerts[1]?.explanation.calculation).toMatch(/task_dependencies|bloqueadas/);

      expect(
        detectDecisionAlerts(
          alertInput({ tasks: [...overdue.slice(0, 4), ...blocked.slice(0, 4)] }),
        ),
      ).toHaveLength(0);
      const finished = Array.from({ length: 6 }, (_, index) =>
        task({
          id: `finished-${index}`,
          status: 'completed',
          dueDate: '2026-11-01',
          completedAt: '2026-11-02T12:00:00.000Z',
        }),
      );
      expect(detectDecisionAlerts(alertInput({ tasks: finished }))).toHaveLength(0);
    });

    it('tarefa encerrada não conta como dependência acumulada', () => {
      const withDependency = (status: string) =>
        Array.from({ length: 5 }, (_, index) =>
          task({ id: `${status}-${index}`, status, dependencyIds: ['outra'] }),
        );
      const types = (status: string) =>
        detectDecisionAlerts(alertInput({ tasks: withDependency(status) })).map(
          (item) => item.type,
        );
      expect(types('completed')).not.toContain('TASK_BLOCKED_ACCUMULATION');
      expect(types('cancelled')).not.toContain('TASK_BLOCKED_ACCUMULATION');
      expect(types('todo')).toContain('TASK_BLOCKED_ACCUMULATION');
    });

    it('distingue capacidade excedida de capacidade sem medição', () => {
      const over = detectDecisionAlerts(
        alertInput({
          facts: facts({ capacityWeeklyMinutes: 600, timeMinutes: 800, tasksOpen: 2 }),
          sufficiency: { time: sufficiency('sufficient', { confidence: 0.9 }) },
        }),
      );
      expect(over.map((item) => item.type)).toEqual(['CAPACITY_OVERCOMMITTED']);
      expect(over[0]).toMatchObject({ severity: 'risk', area: 'planning', href: '/capacidade' });
      expect(over[0]?.reason).toMatch(/133%/);
      expect(over[0]?.explanation.confidence).toBe(0.9);

      const unmeasured = detectDecisionAlerts(
        alertInput({
          facts: facts({ capacityWeeklyMinutes: 600, timeMinutes: 0, tasksOpen: 3 }),
          sufficiency: {
            time: sufficiency('insufficient', {
              observedDays: 0,
              confidence: 0,
              missing: ['registros de tempo'],
            }),
          },
        }),
      );
      expect(unmeasured.map((item) => item.type)).toEqual(['CAPACITY_UNMEASURED']);
      expect(unmeasured[0]).toMatchObject({
        severity: 'info',
        area: 'planning',
        href: '/tempo',
        explanation: { confidence: 0.4, missing: ['registros de tempo'] },
      });
      expect(
        detectDecisionAlerts(
          alertInput({
            facts: facts({ capacityWeeklyMinutes: null, timeMinutes: 0, tasksOpen: 3 }),
            sufficiency: { time: sufficiency('insufficient') },
          }),
        ),
      ).toHaveLength(0);
    });

    it('alerta limite financeiro informado e área estratégica sem observações', () => {
      const alerts = detectDecisionAlerts(
        alertInput({
          goals: [goal({ id: 'goal-health', area: 'health' })],
          facts: facts({ financeExpenseCents: 15_000, financeExpenses: 2, healthObservations: 0 }),
          financeLimitCents: 10_000,
        }),
      );
      expect(alerts.map((item) => item.type)).toEqual([
        'FINANCE_LIMIT_EXCEEDED',
        'STRATEGIC_AREA_WITHOUT_DATA',
      ]);
      expect(alerts[0]).toMatchObject({
        severity: 'risk',
        area: 'finance',
        href: '/financas',
        evidence: [
          { label: 'Limite (centavos)', value: '10000' },
          { label: 'Despesas (centavos)', value: '15000' },
        ],
      });
      expect(alerts[1]).toMatchObject({
        severity: 'info',
        area: 'health',
        entityId: null,
        href: null,
        explanation: { missing: ['observações de health'] },
      });

      const noSignals = detectDecisionAlerts(
        alertInput({
          goals: [goal({ area: 'health' })],
          facts: facts({ financeExpenseCents: 10_000, financeExpenses: 2, healthObservations: 1 }),
          financeLimitCents: 10_000,
        }),
      );
      expect(noSignals).toHaveLength(0);
      expect(
        detectDecisionAlerts(
          alertInput({
            facts: facts({ financeExpenseCents: 15_000 }),
            financeLimitCents: null,
          }),
        ).map((item) => item.type),
      ).not.toContain('FINANCE_LIMIT_EXCEEDED');
    });

    it('dedupe por id estável e produz saída determinística', () => {
      const stale = goal({ id: 'goal-duplicate', updatedAt: STALE_UPDATED_AT });
      const input = alertInput({ goals: [stale, { ...stale }] });
      const alerts = detectDecisionAlerts(input);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]?.id).toMatch(/^[0-9a-z]+$/);
      expect(detectDecisionAlerts(input)).toEqual(alerts);

      const distinct = detectDecisionAlerts(
        alertInput({ goals: [stale, goal({ id: 'goal-distinct', updatedAt: STALE_UPDATED_AT })] }),
      );
      expect(distinct).toHaveLength(2);
      expect(new Set(distinct.map((item) => item.id)).size).toBe(2);
    });

    it('preserva reconhecidos e dispensados com a versão armazenada', () => {
      const stale = goal({ id: 'goal-state', updatedAt: STALE_UPDATED_AT });
      const original = detectDecisionAlerts(alertInput({ goals: [stale] }))[0];
      expect(original).toBeDefined();
      if (original === undefined) return;

      const acknowledged: StoredAlertState = { state: 'acknowledged', version: 3 };
      const withAck = detectDecisionAlerts(
        alertInput({ goals: [stale], states: { [original.id]: acknowledged } }),
      );
      expect(withAck).toHaveLength(1);
      expect(withAck[0]).toMatchObject({ state: 'acknowledged', stateVersion: 3 });
      expect(withAck[0]?.id).toBe(original.id);

      // A engine devolve dispensados com o estado persistido; a filtragem da
      // listagem visível é responsabilidade da camada de API.
      const dismissed: StoredAlertState = { state: 'dismissed', version: 4 };
      const withDismissed = detectDecisionAlerts(
        alertInput({ goals: [stale], states: { [original.id]: dismissed } }),
      );
      expect(withDismissed).toHaveLength(1);
      expect(withDismissed[0]).toMatchObject({
        id: original.id,
        state: 'dismissed',
        stateVersion: 4,
      });
      expect(buildDecisionRecommendations({ alerts: withDismissed, period: PERIOD })).toHaveLength(
        0,
      );
    });

    it('ordena por severidade e desempata por id', () => {
      const alerts = detectDecisionAlerts(
        alertInput({
          goals: [goal({ id: 'goal-health', area: 'health', updatedAt: STALE_UPDATED_AT })],
          projects: [project({ id: 'project-stalled', updatedAt: '2026-11-01T12:00:00.000Z' })],
          timeMinutesByProject: { 'project-stalled': 300 },
          facts: facts({ financeExpenseCents: 15_000 }),
          financeLimitCents: 10_000,
        }),
      );
      expect(alerts.length).toBeGreaterThanOrEqual(4);
      expect(alerts[0]?.severity).toBe('risk');
      expect(alerts.at(-1)?.severity).toBe('info');
      const ranks = alerts.map((item) => DECISION_SEVERITIES.indexOf(item.severity));
      expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
      for (const severity of DECISION_SEVERITIES) {
        const ids = alerts.filter((item) => item.severity === severity).map((item) => item.id);
        expect(ids).toEqual([...ids].sort());
      }
    });

    it('limita a quantidade de alertas', () => {
      const goals = Array.from({ length: MAX_DECISION_ALERTS + 5 }, (_, index) =>
        goal({ id: `goal-${String(index).padStart(2, '0')}`, updatedAt: STALE_UPDATED_AT }),
      );
      const alerts = detectDecisionAlerts(alertInput({ goals }));
      expect(alerts).toHaveLength(MAX_DECISION_ALERTS);
      expect(new Set(alerts.map((item) => item.id)).size).toBe(MAX_DECISION_ALERTS);
    });

    it('não replica texto sensível de campos que não compõem o alerta', () => {
      const markers = ['CPF 111.222.333-44', 'senha=abc123', 'token-supersecreto'];
      const alerts = detectDecisionAlerts(
        alertInput({
          projects: [project({ updatedAt: '2026-11-01T12:00:00.000Z' })],
          timeMinutesByProject: { 'project-1': 300 },
          milestones: [milestone({ id: 'token-supersecreto' })],
          periods: periods({ label: 'token-supersecreto' }),
          crossDomain: [analysis({ label: 'CPF 111.222.333-44', descriptive: 'senha=abc123' })],
        }),
      );
      expect(alerts.length).toBeGreaterThan(0);
      const serialized = JSON.stringify(alerts);
      for (const marker of markers) expect(serialized).not.toContain(marker);
    });

    it('rejeita instante inválido', () => {
      expectDomainError(
        () => detectDecisionAlerts(alertInput({ now: 'agora' })),
        'VALIDATION_ERROR',
      );
    });
  });

  describe('buildDecisionRecommendations', () => {
    it('aplica a fórmula de score, ranqueia e preserva a prioridade declarada', () => {
      const recommendations = buildDecisionRecommendations({
        alerts: [
          alert({ id: 'alert-goal', declaredPriority: 1 }),
          alert({
            id: 'alert-overdue',
            type: 'TASK_OVERDUE_ACCUMULATION',
            title: 'Reduzir acúmulo de prazos',
          }),
        ],
        period: PERIOD,
      });
      expect(recommendations.map((item) => item.alertId)).toEqual(['alert-overdue', 'alert-goal']);
      expect(recommendations[0]).toMatchObject({
        urgency: 'now',
        effortMinutes: 25,
        score: 51,
        suggestedPriority: 3,
        declaredPriority: null,
        confidence: 0.7,
      });
      expect(recommendations[1]).toMatchObject({
        urgency: 'soon',
        effortMinutes: 20,
        score: 44,
        suggestedPriority: 3,
        declaredPriority: 1,
      });
      expect(recommendations[1]?.explanation.calculation).toBe(DECISION_PRIORITY_FORMULA);
      expect(recommendations[1]?.algorithmVersion).toBe(DECISION_ALGORITHMS.recommendation);
    });

    it('desconta alertas reconhecidos e considera severidade e esforço', () => {
      const open = buildDecisionRecommendations({
        alerts: [alert({ id: 'a' })],
        period: PERIOD,
      })[0];
      const acknowledged = buildDecisionRecommendations({
        alerts: [alert({ id: 'a', state: 'acknowledged' })],
        period: PERIOD,
      })[0];
      expect(open?.score).toBe(44);
      expect(acknowledged?.score).toBe((open?.score ?? 0) - 5);

      const info = buildDecisionRecommendations({
        alerts: [
          alert({
            id: 'info',
            type: 'CAPACITY_UNMEASURED',
            severity: 'info',
            explanation: explanation({ confidence: 0.4 }),
          }),
        ],
        period: PERIOD,
      })[0];
      expect(info).toMatchObject({ score: 22, suggestedPriority: 4, effortMinutes: null });

      const critical = buildDecisionRecommendations({
        alerts: [
          alert({
            id: 'critical',
            type: 'TASK_OVERDUE_ACCUMULATION',
            severity: 'critical',
          }),
        ],
        period: PERIOD,
      })[0];
      expect(critical).toMatchObject({ score: 61, suggestedPriority: 2 });
    });

    it('ignora tipos desconhecidos, dispensados e limita a oito', () => {
      const known = Array.from({ length: MAX_DECISION_RECOMMENDATIONS + 2 }, (_, index) =>
        alert({ id: `alert-${index}` }),
      );
      const recommendations = buildDecisionRecommendations({
        alerts: [
          ...known,
          alert({ id: 'alert-unknown', type: 'TIPO_DESCONHECIDO' }),
          alert({ id: 'alert-dismissed', state: 'dismissed' }),
        ],
        period: PERIOD,
      });
      expect(recommendations).toHaveLength(MAX_DECISION_RECOMMENDATIONS);
      const ids = recommendations.map((item) => item.alertId);
      expect(ids).not.toContain('alert-unknown');
      expect(ids).not.toContain('alert-dismissed');
    });

    it('consolida limitações sem duplicatas e mantém determinismo', () => {
      const input = {
        alerts: [
          alert({
            explanation: explanation({
              limitations: ['Limitação da evidência', 'Limitação da evidência'],
              missing: ['registros'],
            }),
          }),
        ],
        period: PERIOD,
      };
      const [recommendation] = buildDecisionRecommendations(input);
      expect(recommendation?.limitations).toContain('Limitação da evidência');
      expect(recommendation?.limitations).toContain(
        'Prioridade sugerida não substitui prioridade declarada.',
      );
      expect(new Set(recommendation?.limitations).size).toBe(recommendation?.limitations.length);
      expect(recommendation?.explanation.missing).toEqual(['registros']);
      expect(buildDecisionRecommendations(input)).toEqual(buildDecisionRecommendations(input));
    });
  });

  describe('buildNextBestAction', () => {
    it('reutiliza NextAction válido e sinaliza bloqueios e alertas de risco', () => {
      const sourceInput = {
        alerts: [alert()],
        period: PERIOD,
      };
      const input = {
        period: PERIOD,
        next: nextAction(),
        blockedTaskIds: ['task-1'],
        goalIdByTask: { 'task-1': 'goal-1' },
        estimateByTask: { 'task-1': 45 },
        sufficiency: {},
        alerts: sourceInput.alerts,
        recommendations: buildDecisionRecommendations(sourceInput),
        activeCycleId: 'cycle-1',
      };
      const result = buildNextBestAction(input);
      expect(result).toMatchObject({
        id: 'task:task-1',
        kind: 'task',
        title: 'Revisar plano de estudos',
        why: 'Próxima ação: tarefa disponível, prioridade high.',
        goalId: 'goal-1',
        projectId: 'project-1',
        expectedImpact: expect.stringContaining('Revisar plano de estudos'),
        effortMinutes: 45,
        confidence: 0.8,
        blockers: ['dependências não resolvidas', '1 alerta(s) de risco'],
        algorithmVersion: DECISION_ALGORITHMS.nextAction,
      });
      expect(result.sources).toContain('planning_cycles');
      expect(result.sources).toContain('goals');
      expect(result.explanation.missing).toEqual([]);
      expect(result.explanation.limitations).toEqual(
        expect.arrayContaining(['dependências não resolvidas', '1 alerta(s) de risco']),
      );
      expect(buildNextBestAction(input)).toEqual(result);

      const unblocked = buildNextBestAction({
        ...input,
        blockedTaskIds: [],
        alerts: [],
        recommendations: [],
        activeCycleId: null,
      });
      expect(unblocked.blockers).toEqual([]);
      expect(unblocked.sources).toEqual(['tasks', 'projects']);
    });

    it('não inventa esforço quando a tarefa não tem estimativa', () => {
      const result = buildNextBestAction({
        period: PERIOD,
        next: nextAction(),
        blockedTaskIds: [],
        goalIdByTask: {},
        estimateByTask: { 'task-1': null },
        sufficiency: {},
        alerts: [],
        recommendations: [],
        activeCycleId: null,
      });
      expect(result.effortMinutes).toBeNull();
      expect(result.explanation.missing).toEqual(['estimativa de esforço']);
      expect(result.explanation.limitations.join(' ')).toMatch(/Esforço não estimado/);
    });

    it('sugere coleta de dados quando falta evidência para escolher', () => {
      const result = buildNextBestAction({
        period: PERIOD,
        next: null,
        blockedTaskIds: [],
        goalIdByTask: {},
        estimateByTask: {},
        sufficiency: {
          time: sufficiency('partial', {
            sources: ['time_entries', 'finance_transactions'],
            missing: ['registros de tempo', 'lançamentos'],
          }),
        },
        alerts: [],
        recommendations: [],
        activeCycleId: null,
      });
      expect(result).toMatchObject({
        id: 'data:collect-evidence',
        kind: 'data_collection',
        title: 'Registrar dados antes de decidir',
        goalId: null,
        projectId: null,
        effortMinutes: null,
        blockers: [],
        confidence: 0.3,
        algorithmVersion: DECISION_ALGORITHMS.nextAction,
      });
      expect(result.why).toMatch(/evidência suficiente/);
      expect(result.explanation.missing).toEqual(['registros de tempo', 'lançamentos']);
      expect(result.sources).toEqual(['time_entries', 'finance_transactions']);
      expect(result.explanation.cannotConclude).toMatch(/Nenhuma prioridade/);
    });

    it('cai para coleta com fontes padrão quando não há tarefa executável', () => {
      const result = buildNextBestAction({
        period: PERIOD,
        next: null,
        blockedTaskIds: [],
        goalIdByTask: {},
        estimateByTask: {},
        sufficiency: { time: sufficiency('sufficient') },
        alerts: [],
        recommendations: [],
        activeCycleId: null,
      });
      expect(result.why).toMatch(/tarefa executável/);
      expect(result.explanation.missing).toEqual(['tarefas executáveis']);
      expect(result.sources).toEqual(['tasks', 'goals']);
    });
  });

  describe('comparePeriodMetric', () => {
    it('soma janelas observadas e calcula variação percentual', () => {
      const result = comparePeriodMetric({
        metric: 'study_minutes',
        current: series([10, 20, 30]),
        previous: series([5, 5, 5]),
        coverage: 0.5,
      });
      expect(result).toEqual({
        metric: 'study_minutes',
        current: 60,
        previous: 15,
        delta: 45,
        changePercent: 300,
        status: 'ok',
        coverage: 0.5,
        limitations: [],
      });
    });

    it('não compara janelas com menos de três dias observados', () => {
      const result = comparePeriodMetric({
        metric: 'time_minutes',
        current: series([10, 20, null]),
        previous: series([5, 5, 5]),
        coverage: 1,
      });
      expect(result).toMatchObject({
        current: 30,
        previous: 15,
        delta: null,
        changePercent: null,
        status: 'insufficient_data',
      });
      expect(result.limitations[0]).toMatch(/3 dias observados/);
    });

    it('omite variação percentual com base anterior zero', () => {
      const result = comparePeriodMetric({
        metric: 'tasks_completed',
        current: series([10, 10, 10]),
        previous: series([0, 0, 0]),
        coverage: null,
      });
      expect(result).toMatchObject({
        current: 30,
        previous: 0,
        delta: 30,
        changePercent: null,
        status: 'ok',
        coverage: null,
      });
      expect(result.limitations).toContain('Base anterior zero: variação percentual não exibida.');
    });

    it('mantém sinal negativo e não preenche lacunas com zero', () => {
      const negative = comparePeriodMetric({
        metric: 'study_minutes',
        current: series([10, 10, 10]),
        previous: series([20, 20, 20]),
        coverage: 1,
      });
      expect(negative).toMatchObject({ delta: -30, changePercent: -50, status: 'ok' });

      const gaps = comparePeriodMetric({
        metric: 'study_minutes',
        current: series([10, null, 20, 30]),
        previous: series([null, null, null, null]),
        coverage: null,
      });
      expect(gaps).toMatchObject({
        current: 60,
        previous: null,
        delta: null,
        changePercent: null,
        status: 'insufficient_data',
      });
    });
  });

  describe('buildPerformanceReview', () => {
    it('consolida revisão semanal com seções, fatos e limitações de snapshot', () => {
      const input = reviewInput();
      const review = buildPerformanceReview(input);
      expect(review).toMatchObject({
        kind: 'weekly',
        period: PERIOD,
        previous: PREVIOUS,
        persistedSnapshot: false,
        comparisons: input.comparisons,
        algorithmVersion: DECISION_ALGORITHMS.review,
      });
      expect(review.sections.map((section) => section.title)).toEqual([
        'Avanços e execução',
        'Alertas e recomendações',
        'Cobertura',
      ]);
      expect(review.sections[0]?.items).toEqual([
        { label: 'Tarefas concluídas', value: '7', kind: 'observed', sources: ['tasks'] },
        { label: 'Projetos movimentados', value: '2', kind: 'observed', sources: ['projects'] },
        {
          label: 'Minutos de estudo',
          value: '180',
          kind: 'observed',
          sources: ['study_sessions'],
        },
      ]);
      expect(review.sections[1]?.items[0]).toMatchObject({
        label: 'Objetivo sem progresso registrado',
        value: 'risk · open',
        kind: 'calculated',
      });
      expect(review.sections[2]?.items[0]).toMatchObject({
        label: 'time',
        value: 'sufficient · cobertura 1',
        kind: 'observed',
      });
      expect(review.limitations).toContain(
        'Snapshot encerrado existente não é recalculado; esta é uma consolidação sob demanda.',
      );
      expect(review.limitations).toContain(
        'Nenhum snapshot persistido foi encontrado para este período.',
      );
      expect(review.explanation.confidence).toBe(0.8);
    });

    it('consolida revisão mensal com análises entre domínios e comparações', () => {
      const review = buildPerformanceReview(reviewInput({ kind: 'monthly' }));
      expect(review.sections.map((section) => section.title)).toEqual([
        'Evolução por área',
        'Execução versus planejamento',
        'Comparações',
        'Alertas e recomendações',
      ]);
      expect(review.sections[0]?.items[0]).toMatchObject({
        label: 'Tempo registrado versus avanço de projetos',
        value: 'relação positive · r=0.8',
        kind: 'calculated',
        sources: ['time_entries', 'projects', 'tasks'],
      });
      expect(review.sections[1]?.items).toEqual(
        expect.arrayContaining([
          {
            label: 'Capacidade configurada',
            value: '600 min/semana',
            kind: 'observed',
            sources: ['capacity_profiles'],
          },
        ]),
      );
      expect(review.sections[2]?.items).toEqual([]);

      const withoutData = buildPerformanceReview(
        reviewInput({
          kind: 'monthly',
          facts: facts({ capacityWeeklyMinutes: null }),
          crossDomain: [
            analysis({ status: 'insufficient_data', correlation: null, relation: 'not_estimated' }),
          ],
        }),
      );
      expect(withoutData.sections[0]?.items[0]).toMatchObject({
        kind: 'insufficient',
        value: 'insufficient_data',
      });
      expect(withoutData.sections[1]?.items).toEqual(
        expect.arrayContaining([
          {
            label: 'Capacidade configurada',
            value: 'não informada',
            kind: 'insufficient',
            sources: ['capacity_profiles'],
          },
        ]),
      );
    });

    it('consolida revisão trimestral com planejado x realizado e riscos', () => {
      const review = buildPerformanceReview(reviewInput({ kind: 'quarterly' }));
      expect(review.sections.map((section) => section.title)).toEqual([
        'Planejado versus realizado',
        'Riscos observados',
        'Decisões para o próximo ciclo',
        'Hipóteses e limitações',
      ]);
      expect(review.sections[0]?.items.map((item) => item.label)).toEqual([
        'Ciclo',
        'Objetivos planejados',
        'Objetivos concluídos',
        'Projetos concluídos',
        'Capacidade utilizada',
      ]);
      expect(review.sections[0]?.items[0]).toMatchObject({
        value: 'Ciclo 2026.4',
        kind: 'observed',
        sources: ['planning_cycles'],
      });
      expect(review.sections[0]?.items.at(-1)).toMatchObject({
        value: '420 min registrados',
        kind: 'observed',
      });

      const withoutData = buildPerformanceReview(
        reviewInput({
          kind: 'quarterly',
          facts: facts(),
          sufficiency: {
            time: sufficiency('insufficient', {
              observedDays: 0,
              limitations: ['Sem tempo registrado'],
            }),
          },
          comparisons: [comparison({ limitations: ['Janela curta'] })],
          persistedSnapshot: true,
        }),
      );
      expect(withoutData.sections[0]?.items[0]).toMatchObject({
        value: 'sem ciclo ativo',
        kind: 'insufficient',
      });
      expect(withoutData.sections[0]?.items.at(-1)).toMatchObject({ kind: 'insufficient' });
      expect(withoutData.limitations).toContain('Sem tempo registrado');
      expect(withoutData.limitations).toContain('Janela curta');
      expect(withoutData.limitations).not.toContain(
        'Nenhum snapshot persistido foi encontrado para este período.',
      );
      expect(withoutData.persistedSnapshot).toBe(true);
    });

    it('limita alertas e recomendações a cinco itens por seção', () => {
      const alerts = Array.from({ length: 7 }, (_, index) =>
        alert({ id: `alert-${index}`, title: `Alerta ${index}` }),
      );
      const review = buildPerformanceReview(
        reviewInput({
          alerts,
          recommendations: buildDecisionRecommendations({ alerts, period: PERIOD }),
        }),
      );
      const section = review.sections.find((item) => item.title === 'Alertas e recomendações');
      expect(section?.items).toHaveLength(10);
      expect(section?.items.slice(0, 5).map((item) => item.label)).toEqual(
        alerts.slice(0, 5).map((item) => item.title),
      );
    });

    it('produz saída determinística com fontes consolidadas', () => {
      const input = reviewInput();
      const review = buildPerformanceReview(input);
      expect(buildPerformanceReview(input)).toEqual(review);
      expect(review.explanation.sources).toEqual(['time_entries', 'study_sessions']);
      expect(review.explanation.identified).toBe('Revisão weekly consolidada');
      expect(review.explanation.cannotConclude).toMatch(/não aprovam decisões/);
    });
  });
});
