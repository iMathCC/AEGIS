import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { GoalDashboardData, GoalDetailDto, LifeGoalDto } from '@personal-os/shared';
import { describe, expect, it } from 'vitest';
import { GoalDetail } from '@/features/goals/GoalDetail';
import { GoalForm } from '@/features/goals/GoalForm';
import { GoalsInsights } from '@/features/goals/GoalsInsights';
import { attentionOption, areaProgressOption } from '@/features/goals/goals-chart-options';
import {
  attentionLabel,
  formatGoalDate,
  formatPercent,
  horizonLabel,
  progressBasisLabel,
  statusLabel,
} from '@/features/goals/format';

const dashboard: GoalDashboardData = {
  date: '2026-11-21',
  timezone: 'America/Sao_Paulo',
  summary: {
    active: 2,
    paused: 0,
    achieved: 1,
    cancelled: 0,
    draft: 1,
    inProgress: 1,
    overdue: 1,
    stale: 0,
    total: 4,
  },
  progress: { overall: 42.5, knownCount: 2, activeCount: 2 },
  byArea: [
    {
      areaKey: 'career',
      areaName: 'Carreira',
      active: 1,
      achieved: 0,
      overdue: 1,
      averageProgress: 42.5,
      knownProgressCount: 1,
    },
    {
      areaKey: 'health',
      areaName: 'Saúde',
      active: 1,
      achieved: 1,
      overdue: 0,
      averageProgress: null,
      knownProgressCount: 0,
    },
  ],
  deadlines: [
    { id: 'goal-1', title: 'Objetivo com prazo', targetDate: '2026-11-25', areaKey: 'career' },
  ],
  attention: [
    {
      id: 'goal-1',
      title: 'Objetivo com prazo',
      areaKey: 'career',
      score: 70,
      level: 'high',
      reasons: [{ code: 'DUE_SOON', message: 'Prazo próximo.' }],
    },
  ],
  milestones: [
    {
      id: 'milestone-1',
      goalId: 'goal-1',
      title: 'Marco registrado',
      dueDate: '2026-11-24',
      status: 'pending',
    },
  ],
  studies: {
    linkedGoals: 1,
    totalMinutes: 120,
    sessionCount: 3,
    goalsWithoutRecentActivity: 0,
    truncated: false,
  },
  algorithms: {
    goalProgress: 'goal-minutes-progress-v1',
    attention: 'goal-attention-v1',
    studyMinutes: 'study-minute-observation-v1',
  },
  generatedAt: '2026-11-21T12:00:00.000Z',
  truncated: false,
};

const goal: LifeGoalDto = {
  id: 'goal-1',
  areaId: 'area-career',
  areaKey: 'career',
  areaName: 'Carreira',
  parentGoalId: null,
  title: 'Objetivo com prazo',
  description: null,
  horizon: 'medium',
  status: 'active',
  priority: 5,
  startDate: '2026-11-01',
  targetDate: '2026-11-25',
  successCriteria: null,
  progressMode: 'manual',
  manualProgress: 20,
  progress: {
    percent: null,
    basis: 'unavailable',
    algorithmVersion: null,
    achieved: false,
    truncated: false,
  },
  milestoneCount: 1,
  pendingMilestoneCount: 1,
  attention: {
    score: 70,
    level: 'high',
    reasons: [{ code: 'DUE_SOON', message: 'Prazo próximo.' }],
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
  version: 3,
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-21T12:00:00.000Z',
};

const detail: GoalDetailDto = {
  goal,
  milestones: [
    {
      id: 'milestone-1',
      goalId: goal.id,
      title: 'Marco registrado',
      description: null,
      dueDate: '2026-11-24',
      status: 'pending',
      completedAt: null,
      version: 1,
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-01T12:00:00.000Z',
    },
  ],
  history: [
    {
      id: 2,
      action: 'update',
      createdAt: '2026-11-21T12:00:00.000Z',
      changes: [{ field: 'priority', from: '3', to: '5' }],
    },
  ],
};

async function noop(): Promise<boolean> {
  return true;
}

function noopDetail(): Promise<boolean> {
  return noop();
}

describe('formatação de Objetivos', () => {
  it('preserva ausência de dados e rótulos determinísticos', () => {
    expect(formatPercent(null)).toBe('Sem dados');
    expect(formatPercent(42.5)).toBe('42.5%');
    expect(formatPercent(40)).toBe('40%');
    expect(formatGoalDate(null)).toBe('Sem prazo');
    expect(formatGoalDate('2026-11-21')).toBe('21/11/2026');
    expect(statusLabel('active')).toBe('Ativo');
    expect(horizonLabel('long')).toBe('Longo prazo');
    expect(attentionLabel('high')).toBe('Atenção alta');
    expect(progressBasisLabel('unavailable')).toBe('Sem dados suficientes');
  });

  it('mantém null em progresso por área e limita a lista de prioridade', () => {
    expect(areaProgressOption(dashboard)).toMatchObject({
      xAxis: { data: ['Carreira', 'Saúde'] },
      series: [{ data: [42.5, null] }],
    });
    expect(attentionOption(dashboard)).toMatchObject({
      series: [{ data: [70] }],
    });
  });
});

describe('componentes de Objetivos', () => {
  it('renderiza o painel separando fatos, métricas e recomendações', () => {
    const html = renderToStaticMarkup(<GoalsInsights dashboard={dashboard} />);
    expect(html).toContain('Fatos registrados');
    expect(html).toContain('Métricas calculadas');
    expect(html).toContain('Priorização determinística');
    expect(html).toContain('Objetivo com prazo');
    expect(html).toContain('goal-attention-v1');
    expect(html).not.toContain('NaN');
  });

  it('não inventa valores em um painel vazio', () => {
    const empty: GoalDashboardData = {
      ...dashboard,
      summary: { ...dashboard.summary, active: 0, total: 0, overdue: 0 },
      progress: { overall: null, knownCount: 0, activeCount: 0 },
      byArea: [],
      deadlines: [],
      attention: [],
      milestones: [],
      studies: { ...dashboard.studies, linkedGoals: 0, totalMinutes: 0, sessionCount: 0 },
    };
    const html = renderToStaticMarkup(<GoalsInsights dashboard={empty} />);
    expect(html).toContain('Sem dados');
    expect(html).toContain('Nenhum sinal de atenção registrado');
    expect(html).not.toContain('0%');
  });

  it('exibe progresso ausente como ausência e distingue sinal de estudos', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <GoalDetail
          detail={{ status: 'ready', data: detail }}
          busy={false}
          onClose={noopDetail}
          onEdit={noopDetail}
          onSetStatus={() => noop()}
          onSetProgress={() => noop()}
          onAddMilestone={() => noop()}
          onUpdateMilestone={() => noop()}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Sem dados suficientes — ausência não é zero');
    expect(html).toContain('Sem vínculo com a métrica de minutos de estudo');
    expect(html).toContain('Marco registrado');
    expect(html).toContain('priority');
  });

  it('renderiza estados vazios de detalhe e formulário acessíveis', () => {
    const idle = renderToStaticMarkup(
      <MemoryRouter>
        <GoalDetail
          detail={{ status: 'idle' }}
          busy={false}
          onClose={noopDetail}
          onEdit={noopDetail}
          onSetStatus={() => noop()}
          onSetProgress={() => noop()}
          onAddMilestone={() => noop()}
          onUpdateMilestone={() => noop()}
        />
      </MemoryRouter>,
    );
    expect(idle).toContain('Selecione um objetivo');

    const form = renderToStaticMarkup(
      <GoalForm
        areas={[{ id: 'area-career', key: 'career', name: 'Carreira' }]}
        goal={null}
        busy={false}
        onSave={() => noop()}
        onCancel={noopDetail}
      />,
    );
    expect(form).toContain('Criar objetivo');
    expect(form).toContain('required');
    expect(form).toContain('Critério de sucesso');
  });
});
