import {
  createPersonalObservationRequestSchema,
  createStudySessionRequestSchema,
  createTaskBodySchema,
  type CapacityProfileDto,
  type CapacityResultDto,
  type CreatePersonalObservationRequest,
  type CreateStudySessionRequest,
  type CreateTaskBody,
  type DecisionAlertDto,
  type DecisionNextActionDto,
  type ExecutionDashboardData,
  type IntelligenceDashboardData,
  type PersonalObservationKind,
  type PlanPriority,
  type TaskDto,
  type TaskStatus,
} from '@personal-os/shared';
import { localDateIn } from '@/features/studies/time';
/** Saudação calculada no fuso da conta, sem usar a hora do servidor. */
export function greetingFor(timezone: string, now: Date): string {
  let zone = timezone;
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: zone }).format(now);
  } catch {
    zone = 'America/Sao_Paulo';
  }
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Nenhum número é inventado: cada indicador diz se o dado existe, falta ou carrega. */
type DataState = 'loading' | 'unavailable' | 'empty' | 'ready';

export interface DayIndicator {
  readonly id: string;
  readonly label: string;
  readonly value: number | null;
  readonly state: DataState;
  readonly hint: string;
}

function countIndicator(
  id: string,
  label: string,
  value: number | null | undefined,
  loading: boolean,
  hint: string,
): DayIndicator {
  if (loading) {
    return { id, label, value: null, state: 'loading', hint: 'Carregando dado real…' };
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return {
      id,
      label,
      value: null,
      state: 'unavailable',
      hint: 'Dado indisponível nesta consulta; não foi assumido como zero.',
    };
  }
  return {
    id,
    label,
    value,
    state: value === 0 ? 'empty' : 'ready',
    hint: value === 0 ? 'Nenhum registro encontrado.' : hint,
  };
}

export interface DayIndicatorInput {
  readonly execution: ExecutionDashboardData | null;
  readonly executionLoading: boolean;
  readonly capacity: CapacityResultDto | null;
  readonly capacityLoading: boolean;
  readonly alertCount: number | null;
  readonly alertsLoading: boolean;
}

export function deriveDayIndicators(input: DayIndicatorInput): DayIndicator[] {
  const signals = input.execution?.signals;
  const pending = signals === undefined ? null : signals.executableTasks + signals.blockedTasks;
  return [
    countIndicator(
      'pending',
      'Pendentes (executáveis ou bloqueadas)',
      pending,
      input.executionLoading,
      'Soma de tarefas executáveis e bloqueadas; atrasadas aparecem separadamente.',
    ),
    countIndicator(
      'due-today',
      'Vencem hoje',
      signals?.dueToday,
      input.executionLoading,
      'Prazo local igual à data da conta.',
    ),
    countIndicator(
      'overdue',
      'Atrasadas',
      signals?.overdueTasks,
      input.executionLoading,
      'Prazo anterior à data local da conta.',
    ),
    countIndicator(
      'blocked',
      'Bloqueadas',
      signals?.blockedTasks,
      input.executionLoading,
      'Dependências não resolvidas ou situação bloqueada.',
    ),
    countIndicator(
      'completed',
      'Concluídas hoje',
      signals?.completedTasksToday,
      input.executionLoading,
      'Conclusões registradas com data local de hoje.',
    ),
    countIndicator(
      'committed',
      'Compromisso semanal (min)',
      input.capacity?.committedMinutes,
      input.capacityLoading,
      'Soma de estimativas de tarefas; não é tempo efetivamente trabalhado.',
    ),
    countIndicator(
      'alerts',
      'Alertas em aberto',
      input.alertCount,
      input.alertsLoading,
      'Sinais calculados pela camada de decisão; nenhum é executado automaticamente.',
    ),
  ];
}

type PriorityKind = 'next-action' | 'risk' | 'decision-alert' | 'intelligence' | 'action';

export interface PriorityItem {
  readonly id: string;
  readonly kind: PriorityKind;
  readonly title: string;
  readonly detail: string;
  /** Origem legível: o usuário precisa saber por que o item está aqui. */
  readonly source: string;
  readonly href: string;
  readonly taskId: string | null;
  readonly version: number | null;
  readonly taskStatus: TaskStatus | null;
  readonly declaredPriority: string | null;
  readonly calculatedScore: number | null;
  readonly rank: number;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Só aceita destinos internos: a UI nunca segue um href arbitrário vindo da API. */
export function safeInternalHref(href: string | null | undefined, fallback: string): string {
  if (href === null || href === undefined) return fallback;
  if (!href.startsWith('/') || href.startsWith('//') || href.includes('\\')) return fallback;
  // Caracteres de controle/espaços no início do caminho podem virar "//" no navegador.
  if (hasControlCharacter(href) || /^\/\s/.test(href)) return fallback;
  return href;
}

function taskHref(taskId: string): string {
  return `/tarefas?taskId=${encodeURIComponent(taskId)}`;
}

export interface PriorityInput {
  readonly execution: ExecutionDashboardData | null;
  readonly tasks: readonly TaskDto[];
  readonly nextActions: readonly DecisionNextActionDto[];
  readonly alerts: readonly DecisionAlertDto[];
  readonly intelligence: IntelligenceDashboardData | null;
}

type TaskIndex = ReadonlyMap<string, TaskDto>;
type NextAction = NonNullable<ExecutionDashboardData['nextAction']>;
type ExecutionRisk = ExecutionDashboardData['risks'][number];
type IntelligenceAlert = IntelligenceDashboardData['alerts'][number];

function nextActionItem(next: NextAction, tasks: TaskIndex): PriorityItem | null {
  const task = tasks.get(next.taskId);
  // A API calcula elegibilidade; quando a tarefa está na leitura local,
  // uma dependência bloqueadora impede sugerir a ação.
  if (task !== undefined && !task.executable) return null;
  const ctx = [
    next.projectTitle ? `Projeto: ${next.projectTitle}` : null,
    next.dueDate ? `Prazo: ${next.dueDate}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id: `task:${next.taskId}`,
    kind: 'next-action',
    title: next.taskTitle,
    detail: `${next.explanation}${ctx ? ` ${ctx}.` : ''} Motivos: ${next.reasonCodes.join(', ') || 'sem código adicional'}. Regra ${next.algorithmVersion}.`,
    source: 'Próxima ação calculada pela execução',
    href: taskHref(next.taskId),
    taskId: next.taskId,
    version: task?.version ?? null,
    taskStatus: task?.status ?? (next.taskStatus as TaskStatus | undefined) ?? null,
    declaredPriority: next.priority,
    calculatedScore: next.score,
    rank: 0,
  };
}

function riskItem(risk: ExecutionRisk, tasks: TaskIndex): PriorityItem {
  const isTask = risk.kind === 'OVERDUE_TASK';
  const task = isTask ? tasks.get(risk.entityId) : undefined;
  return {
    id: `risk:${risk.kind}:${risk.entityId}`,
    kind: 'risk',
    title: risk.title,
    detail: `${risk.reasons.join(' ') || 'Sem razões adicionais.'} Gravidade ${risk.severity}. Regra ${risk.algorithmVersion}.`,
    source: 'Risco calculado pela execução',
    href: isTask ? taskHref(risk.entityId) : '/execucao',
    taskId: isTask ? risk.entityId : null,
    version: task?.version ?? null,
    taskStatus: task?.status ?? null,
    declaredPriority: null,
    calculatedScore: null,
    rank: risk.severity === 'high' ? 1 : 2,
  };
}

const DECISION_RANK: Readonly<Record<string, number>> = { critical: 0, risk: 1 };

function decisionAlertItem(alert: DecisionAlertDto): PriorityItem {
  return {
    id: `decision:${alert.id}`,
    kind: 'decision-alert',
    title: alert.title,
    detail: `${alert.reason} Evidência: ${alert.evidence.map((item) => `${item.label}: ${item.value}`).join('; ') || 'sem evidência adicional'}. Regra ${alert.ruleVersion}.`,
    source: `Alerta de decisão (${alert.severity}, ${alert.area})`,
    href: safeInternalHref(alert.href, '/inteligencia/alertas'),
    taskId: null,
    version: null,
    taskStatus: null,
    declaredPriority:
      alert.declaredPriority === null ? null : `${alert.declaredPriority}/5 (declarada)`,
    calculatedScore: null,
    rank: DECISION_RANK[alert.severity] ?? 3,
  };
}

function intelligenceItem(alert: IntelligenceAlert): PriorityItem {
  return {
    id: `intel:${alert.code}`,
    kind: 'intelligence',
    title: alert.title,
    detail: `${alert.explanation} Origem ${alert.source}. Regra ${alert.algorithmVersion}.`,
    source: `Inteligência determinística (${alert.severity}, ${alert.category})`,
    href: safeInternalHref(alert.href, '/inteligencia'),
    taskId: null,
    version: null,
    taskStatus: null,
    declaredPriority: null,
    calculatedScore: null,
    rank: alert.severity === 'high' ? 2 : 4,
  };
}

function actionItem(action: DecisionNextActionDto): PriorityItem {
  return {
    id: `action:${action.id}`,
    kind: 'action',
    title: action.title,
    detail: `${action.why} Confiança ${action.confidence}. Regra ${action.algorithmVersion}.`,
    source: 'Próxima ação da camada de decisão',
    href: action.projectId === null ? '/objetivos' : '/projetos',
    taskId: null,
    version: null,
    taskStatus: null,
    declaredPriority: null,
    calculatedScore: null,
    rank: 5,
  };
}

/**
 * Compõe sinais já calculados pela API. Não reexecuta o motor e não altera
 * prioridade declarada: `declaredPriority` e `calculatedScore` convivem.
 */
export function derivePriorityItems(input: PriorityInput): PriorityItem[] {
  const tasks: TaskIndex = new Map(input.tasks.map((task) => [task.id, task]));
  const next = input.execution?.nextAction ?? null;
  const nextItem = next === null ? null : nextActionItem(next, tasks);
  const candidates = [
    ...(nextItem === null ? [] : [nextItem]),
    // A próxima ação já representa a tarefa: o risco de atraso dela seria repetição.
    ...(input.execution?.risks ?? [])
      .map((risk) => riskItem(risk, tasks))
      .filter((item) => item.taskId === null || item.taskId !== nextItem?.taskId),
    ...input.alerts
      .filter((alert) => alert.state === 'open')
      .slice(0, 5)
      .map(decisionAlertItem),
    ...(input.intelligence?.alerts ?? []).slice(0, 4).map(intelligenceItem),
    ...input.nextActions
      .slice(0, 4)
      .filter((action) => action.kind !== 'task' || action.blockers.length === 0)
      .map(actionItem),
  ];

  const used = new Set<string>();
  const items = candidates.filter(({ id }) => {
    if (used.has(id)) return false;
    used.add(id);
    return true;
  });
  return items.sort((a, b) => a.rank - b.rank).slice(0, 8);
}

export interface CapacityRow {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
}

export function deriveCapacityRows(
  capacity: CapacityResultDto | null,
  profile: CapacityProfileDto | null,
  loading: boolean,
): { rows: CapacityRow[]; warnings: string[]; limitation: string | null } {
  if (loading) {
    return { rows: [], warnings: [], limitation: 'Carregando capacidade declarada…' };
  }
  if (profile === null || capacity === null) {
    return {
      rows: [],
      warnings: [],
      limitation:
        'Sem perfil de capacidade declarado ou resposta da API. Nenhum horário ou tempo realizado foi inventado.',
    };
  }
  const minutes = new Intl.NumberFormat('pt-BR');
  const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  const rows: CapacityRow[] = [
    {
      label: 'Capacidade declarada',
      value: `${minutes.format(profile.weeklyMinutes)} min/semana`,
      detail: 'Valor informado pelo usuário, não uma estimativa do sistema.',
    },
    {
      label: 'Reserva de contingência',
      value: `${percent.format(profile.contingencyPercent)}%`,
      detail: 'Percentual declarado no perfil.',
    },
    {
      label: 'Disponível após reservas',
      value: `${minutes.format(capacity.availableMinutes)} min`,
      detail: 'Capacidade menos contingência e indisponibilidades declaradas.',
    },
    {
      label: 'Comprometido',
      value: `${minutes.format(capacity.committedMinutes)} min`,
      detail: 'Soma de estimativas de tarefas; não representa tempo trabalhado.',
    },
    {
      label: 'Restante',
      value: `${minutes.format(capacity.remainingMinutes)} min`,
      detail:
        capacity.remainingMinutes < 0 ? 'Sobrecarga derivada das estimativas.' : 'Saldo derivado.',
    },
    {
      label: 'Cobertura das estimativas',
      value: `${percent.format(capacity.coverage * 100)}%`,
      detail: `${capacity.estimatedTaskCount} tarefa(s) estimada(s); ${capacity.unestimatedTaskCount} sem estimativa.`,
    },
    {
      label: 'Tarefas bloqueadas',
      value: minutes.format(capacity.blockedTaskCount),
      detail: 'Não entram como compromisso executável.',
    },
  ];
  return { rows, warnings: capacity.warnings, limitation: null };
}

export interface DailyReviewGroups {
  readonly facts: string[];
  readonly calculations: string[];
  readonly recommendations: readonly PriorityItem[];
  readonly limitations: string[];
  readonly planned: string[];
  readonly executed: string[];
  readonly pending: string[];
}

export function addLocalDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return utc.toISOString().slice(0, 10);
}

export function taskStatusLabel(status: TaskStatus): string {
  switch (status) {
    case 'todo':
      return 'A fazer';
    case 'in_progress':
      return 'Em andamento';
    case 'blocked':
      return 'Bloqueada';
    case 'completed':
      return 'Concluída';
    case 'cancelled':
      return 'Cancelada';
  }
}

interface DailyReviewInput {
  readonly indicators: readonly DayIndicator[];
  readonly execution: ExecutionDashboardData | null;
  readonly intelligence: IntelligenceDashboardData | null;
  readonly capacity: CapacityResultDto | null;
  readonly priorities: readonly PriorityItem[];
  readonly tasks?: readonly TaskDto[];
  readonly today?: string;
}

function reviewIndicators(indicators: readonly DayIndicator[]) {
  const facts: string[] = [];
  const limitations: string[] = [];
  for (const { id, label, state, value } of indicators) {
    if (id === 'committed' || id === 'alerts' || state === 'loading') continue;
    if (state === 'unavailable') limitations.push(`${label}: dado indisponível.`);
    else facts.push(`${label}: ${value ?? 0}.`);
  }
  return { facts, limitations };
}

function dueLabel(dueDate: string | null, today: string): string {
  if (dueDate === null) return '';
  return dueDate === today ? ' (vence hoje)' : ` (prazo ${dueDate})`;
}

function reviewTasks(tasks: readonly TaskDto[], today: string | null) {
  const planned: string[] = [];
  const executed: string[] = [];
  const pending: string[] = [];
  if (tasks.length === 0 || today === null) {
    const limitations = ['Lista de tarefas não disponível para comparar planejamento e execução.'];
    return { planned, executed, pending, limitations };
  }
  for (const task of tasks) {
    const title = `${task.title}${dueLabel(task.dueDate, today)}`;
    if (task.status === 'completed') executed.push(`${title}.`);
    if (task.status === 'completed' || task.status === 'cancelled') continue;
    const label = `${title} · ${taskStatusLabel(task.status)}${task.overdue ? ' · atrasada' : ''}.`;
    if (task.dueDate === today || task.status === 'in_progress' || task.overdue) {
      planned.push(label);
    }
    pending.push(label);
  }
  const limitations =
    planned.length > 0
      ? []
      : [
          'Nenhuma tarefa prevista para hoje foi identificada nos dados consultados; use as tarefas pendentes como referência.',
        ];
  return { planned, executed, pending, limitations };
}

function reviewCalculations({ execution, capacity, intelligence }: DailyReviewInput): string[] {
  const calculations: string[] = [];
  const next = execution?.nextAction ?? null;
  if (next !== null) {
    calculations.push(
      `Próxima ação: pontuação ${next.score}, motivos ${next.reasonCodes.join(', ') || 'sem código adicional'}, regra ${next.algorithmVersion}.`,
    );
  }
  if (capacity !== null) {
    calculations.push(
      `Capacidade: ${capacity.availableMinutes} min disponíveis, ${capacity.committedMinutes} min comprometidos por estimativa, ${capacity.remainingMinutes} min restantes (regra ${capacity.algorithmVersion}).`,
      ...capacity.warnings,
    );
  }
  for (const metric of (intelligence?.metrics ?? []).slice(0, 6)) {
    calculations.push(`${metric.name}: ${metric.value ?? 'sem dados'} ${metric.unit}.`);
  }
  return calculations;
}

function reviewCoverage({ execution, intelligence }: DailyReviewInput): string[] {
  const limitations = (intelligence?.coverage.sources ?? [])
    .filter((source) => source.recordCount === 0)
    .map((source) => `Sem registros em ${source.label}.`);
  if (intelligence?.truncated === true || execution?.truncated === true) {
    limitations.push('A consulta foi parcial; faltam dados para uma conclusão completa.');
  }
  return limitations;
}

export function deriveDailyReview(input: DailyReviewInput): DailyReviewGroups {
  const indicators = reviewIndicators(input.indicators);
  const tasks = reviewTasks(input.tasks ?? [], input.today ?? input.execution?.date ?? null);
  return {
    facts: indicators.facts,
    calculations: reviewCalculations(input),
    recommendations: [...input.priorities],
    limitations: [...indicators.limitations, ...tasks.limitations, ...reviewCoverage(input)],
    planned: tasks.planned,
    executed: tasks.executed,
    pending: tasks.pending,
  };
}

export interface QuickTaskDraft {
  readonly title: string;
  readonly priority: PlanPriority;
  readonly dueDate: string;
  readonly projectId: string;
  readonly goalId: string;
  readonly estimateMinutes: string;
}

export interface QuickStudyDraft {
  readonly topic: string;
  readonly durationMinutes: string;
}

type ParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

function isIssue(value: unknown): value is { path: readonly unknown[]; message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof value.message === 'string' &&
    'path' in value &&
    Array.isArray(value.path)
  );
}

function issueMessage(error: { readonly issues: readonly unknown[] }): string {
  const first = error.issues.find(isIssue);
  if (first === undefined) return 'Registro inválido.';
  const field = first.path.map(String).join('.');
  return field === '' ? first.message : `${field}: ${first.message}`;
}

/** Valida antes de mutar; rascunho inválido permanece no formulário. */
export function buildQuickTaskInput(draft: QuickTaskDraft): ParseResult<CreateTaskBody> {
  const parsed = createTaskBodySchema.safeParse({
    title: draft.title.trim(),
    priority: draft.priority,
    dueDate: draft.dueDate,
    ...(draft.projectId === '' ? {} : { projectId: draft.projectId }),
    ...(draft.goalId === '' ? {} : { goalId: draft.goalId }),
    ...(draft.estimateMinutes.trim() === ''
      ? {}
      : { estimateMinutes: Number(draft.estimateMinutes) }),
    dependencyIds: [],
    status: 'todo',
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: issueMessage(parsed.error) };
}

export function buildQuickStudyInput(
  draft: QuickStudyDraft,
  timezone: string,
  now: Date,
): ParseResult<CreateStudySessionRequest> {
  const parsed = createStudySessionRequestSchema.safeParse({
    topic: draft.topic.trim(),
    durationMinutes: Number(draft.durationMinutes),
    startedAt: now.toISOString(),
    timezone,
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: issueMessage(parsed.error) };
}

export interface TaskBuckets {
  readonly dueToday: readonly TaskDto[];
  readonly overdue: readonly TaskDto[];
  readonly blocked: readonly TaskDto[];
  readonly upcoming: readonly TaskDto[];
  readonly completedToday: readonly TaskDto[];
  readonly active: readonly TaskDto[];
}

function isActiveTask(task: TaskDto): boolean {
  return task.status !== 'completed' && task.status !== 'cancelled';
}

function isBlockedTask(task: TaskDto): boolean {
  return task.status === 'blocked' || task.dependencyState === 'blocked';
}

/**
 * Organiza a leitura de tarefas para o Cockpit sem recalcular regras do
 * servidor: `overdue`, `dependencyState` e status vêm da API. A data local de
 * conclusão é derivada no fuso da conta para "concluídas hoje".
 */
export function deriveTaskBuckets(
  tasks: readonly TaskDto[],
  today: string,
  timezone: string,
): TaskBuckets {
  const dueToday: TaskDto[] = [];
  const overdue: TaskDto[] = [];
  const blocked: TaskDto[] = [];
  const upcoming: TaskDto[] = [];
  const completedToday: TaskDto[] = [];
  const active: TaskDto[] = [];
  for (const task of tasks) {
    if (isActiveTask(task)) {
      active.push(task);
      if (task.overdue) overdue.push(task);
      if (isBlockedTask(task)) blocked.push(task);
      if (!task.overdue && task.dueDate === today) dueToday.push(task);
      if (!task.overdue && task.dueDate !== null && task.dueDate > today) upcoming.push(task);
    } else if (task.status === 'completed' && task.completedAt !== null) {
      if (localDateIn(timezone, new Date(task.completedAt)) === today) completedToday.push(task);
    }
  }
  return { dueToday, overdue, blocked, upcoming, completedToday, active };
}

export interface QuickObservationDraft {
  readonly kind: PersonalObservationKind;
  readonly title: string;
  readonly content: string;
  readonly relatedTaskId: string;
  readonly confidence: string;
}

/** Valida a captura rápida pelo mesmo contrato compartilhado da API. */
export function buildQuickObservationInput(
  draft: QuickObservationDraft,
  timezone: string,
  now: Date,
): ParseResult<CreatePersonalObservationRequest> {
  const parsed = createPersonalObservationRequestSchema.safeParse({
    kind: draft.kind,
    title: draft.title.trim(),
    content: draft.content.trim() === '' ? null : draft.content.trim(),
    observedAt: now.toISOString(),
    timezone,
    ...(draft.relatedTaskId === '' ? {} : { relatedTaskId: draft.relatedTaskId }),
    ...(draft.confidence.trim() === '' ? {} : { confidence: Number(draft.confidence) }),
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: issueMessage(parsed.error) };
}
