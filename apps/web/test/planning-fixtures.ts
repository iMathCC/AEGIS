import type {
  ExecutionDashboardData,
  LifeGoalDto,
  ProjectDetailDto,
  ProjectSummaryDto,
  TaskDetailDto,
  TaskDto,
  TimelineEventDto,
} from '@personal-os/shared';

export const PROJECT_ID = '019a0000-0000-7000-8000-000000000001';
export const TASK_ID = '019a0000-0000-7000-8000-000000000002';
export const GOAL_ID = '019a0000-0000-7000-8000-000000000003';
export const MILESTONE_ID = '019a0000-0000-7000-8000-000000000004';

const progress = {
  percent: 50,
  basis: 'tasks' as const,
  algorithmVersion: 'project-progress-v1',
  completedTasks: 1,
  eligibleTasks: 2,
  totalTasks: 2,
};

export const project: ProjectSummaryDto = {
  id: PROJECT_ID,
  title: 'Projeto de teste',
  description: 'Descrição real',
  status: 'active',
  priority: 'high',
  startDate: '2026-11-01',
  targetDate: '2026-11-30',
  completedAt: null,
  version: 3,
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-20T12:00:00.000Z',
  progress,
  goalIds: [GOAL_ID],
};

export const projectDetail: ProjectDetailDto = {
  ...project,
  milestones: [
    {
      id: MILESTONE_ID,
      projectId: PROJECT_ID,
      title: 'Marco registrado',
      dueDate: '2026-11-25',
      status: 'pending',
      position: 0,
      completedAt: null,
      version: 1,
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-01T12:00:00.000Z',
    },
  ],
  milestoneProgress: { ...progress, algorithmVersion: 'milestone-progress-v1' },
};

export const task: TaskDto = {
  id: TASK_ID,
  title: 'Tarefa de teste',
  description: null,
  projectId: PROJECT_ID,
  projectTitle: project.title,
  milestoneId: null,
  milestoneTitle: null,
  goalId: null,
  status: 'todo',
  priority: 'high',
  dueDate: '2026-11-21',
  estimateMinutes: 30,
  completedAt: null,
  version: 2,
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-20T12:00:00.000Z',
  overdue: false,
  dependencyState: 'none',
  blockerIds: [],
  executable: true,
  reason: 'Sem dependências pendentes.',
};

export const taskDetail: TaskDetailDto = {
  ...task,
  dependencies: [],
  dependents: [],
};

export const goal: LifeGoalDto = {
  id: GOAL_ID,
  areaId: '019a0000-0000-7000-8000-000000000005',
  areaKey: 'career',
  areaName: 'Carreira',
  parentGoalId: null,
  title: 'Objetivo vinculado',
  description: null,
  horizon: 'medium',
  status: 'active',
  priority: 3,
  startDate: null,
  targetDate: null,
  successCriteria: null,
  progressMode: 'manual',
  manualProgress: null,
  progress: {
    percent: null,
    basis: 'unavailable',
    algorithmVersion: null,
    achieved: false,
    truncated: false,
  },
  milestoneCount: 0,
  pendingMilestoneCount: 0,
  attention: {
    score: 0,
    level: 'none',
    reasons: [],
    algorithmVersion: 'goal-attention-v1',
  },
  studyLink: {
    linked: false,
    areaKey: null,
    metricKey: null,
    window: { from: '2026-11-01', to: '2026-11-21' },
    minutes: 0,
    sessionCount: 0,
    lastActivityDate: null,
    targetMinutes: null,
    truncated: false,
  },
  achievedAt: null,
  archivedAt: null,
  sourceId: 'src_manual',
  version: 1,
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-01T12:00:00.000Z',
};

export const executionDashboard: ExecutionDashboardData = {
  date: '2026-11-21',
  timezone: 'America/Sao_Paulo',
  generatedAt: '2026-11-21T12:00:00.000Z',
  signals: {
    activeProjects: 1,
    stalledProjects: 0,
    overdueTasks: 1,
    blockedTasks: 0,
    executableTasks: 2,
    completedTasksToday: 0,
    dueToday: 1,
    overdueMilestones: 0,
    projectsWithoutTasks: 0,
  },
  nextAction: {
    taskId: TASK_ID,
    taskTitle: 'Tarefa de teste',
    taskStatus: 'todo',
    projectId: PROJECT_ID,
    projectTitle: project.title,
    dueDate: '2026-11-21',
    priority: 'high',
    score: 75,
    reasonCodes: ['DUE_TODAY', 'HIGH_PRIORITY'],
    explanation: 'Próxima ação: tarefa vence hoje, prioridade high.',
    algorithmVersion: 'next-action-v1',
  },
  risks: [
    {
      kind: 'OVERDUE_TASK',
      entityId: TASK_ID,
      title: 'Tarefa atrasada real',
      severity: 'medium',
      dueDate: '2026-11-20',
      reasons: ['Vencida em 2026-11-20.'],
      algorithmVersion: 'execution-risk-v1',
    },
  ],
  projects: [
    {
      id: PROJECT_ID,
      title: project.title,
      status: 'active',
      progress: { percent: 50, basis: 'tasks' },
      activityState: 'active',
      daysSinceActivity: 1,
    },
  ],
  algorithms: {
    progress: 'project-progress-v1',
    activity: 'project-activity-v1',
    blocking: 'task-blocking-v1',
    nextAction: 'next-action-v1',
    risk: 'execution-risk-v1',
  },
  truncated: false,
};

export const timelineEvent: TimelineEventDto = {
  id: '019a0000-0000-7000-8000-000000000006',
  kind: 'completion',
  occurredAt: '2026-11-20T12:00:00.000Z',
  projectId: PROJECT_ID,
  entityId: TASK_ID,
  title: 'Tarefa concluída',
  detail: 'Registro real',
  status: 'completed',
};
