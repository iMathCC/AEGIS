import { describe, expect, it } from 'vitest';
import {
  buildGoalOverview,
  buildMilestoneTimeline,
  countPendingMilestones,
  daysBetweenLocal,
  daysSinceInstant,
  GOAL_PRIORITIZATION_ALGORITHM,
  scoreGoalAttention,
  summarizeStudySignal,
  type GoalForOverview,
} from '../src/goals';

const CLOCK = { nowMs: Date.parse('2026-11-21T12:00:00.000Z'), today: '2026-11-21' };

function goal(overrides: Partial<GoalForOverview> = {}): GoalForOverview {
  return {
    id: 'g1',
    title: 'Evoluir na carreira',
    areaKey: 'career',
    areaName: 'Carreira',
    priority: 3,
    status: 'active',
    targetDate: '2026-12-21',
    lastUpdatedAt: '2026-11-20T12:00:00.000Z',
    progressPercent: 40,
    pendingMilestones: 0,
    ...overrides,
  };
}

describe('datas e regras determinísticas de objetivos', () => {
  it('calcula dias entre datas locais sem usar o fuso do servidor', () => {
    expect(daysBetweenLocal('2026-11-21', '2026-11-21')).toBe(0);
    expect(daysBetweenLocal('2026-11-21', '2026-11-30')).toBe(9);
    expect(daysBetweenLocal('2026-11-30', '2026-11-21')).toBe(-9);
    expect(daysSinceInstant('2026-11-20T12:00:00.000Z', CLOCK.nowMs)).toBe(1);
  });

  it('atribui pontos apenas a fatos registrados e explica cada motivo', () => {
    const result = scoreGoalAttention(
      goal({
        priority: 5,
        targetDate: '2026-10-21',
        lastUpdatedAt: '2026-10-01T12:00:00.000Z',
        pendingMilestones: 4,
      }),
      CLOCK,
    );
    expect(result.score).toBe(82);
    expect(result.level).toBe('high');
    expect(result.algorithmVersion).toBe(GOAL_PRIORITIZATION_ALGORITHM);
    expect(result.reasons.map((reason) => reason.code)).toEqual([
      'HIGH_PRIORITY',
      'OVERDUE',
      'PENDING_MILESTONES',
      'STALE',
    ]);
    expect(result.reasons[1]?.message).toContain('31 dias');
  });

  it('combina prazo próximo e progresso baixo sem declarar risco', () => {
    const result = scoreGoalAttention(goal({ targetDate: '2026-11-28' }), CLOCK);
    expect(result.score).toBe(28);
    expect(result.reasons.map((reason) => reason.code)).toEqual([
      'DUE_SOON',
      'LOW_PROGRESS_NEAR_DEADLINE',
    ]);
  });

  it('não pontua objetivos concluídos, cancelados ou em rascunho', () => {
    for (const status of ['achieved', 'cancelled', 'draft'] as const) {
      const result = scoreGoalAttention(goal({ status }), CLOCK);
      expect(result).toMatchObject({ score: 0, level: 'none', reasons: [] });
    }
  });

  it('representa ausência de progresso como null, nunca como zero', () => {
    const result = scoreGoalAttention(goal({ progressPercent: null, targetDate: null }), CLOCK);
    expect(result.score).toBe(8);
    expect(result.reasons).toEqual([]);
    expect(result.progressPercent).toBeNull();
  });

  it('rejeita entradas inválidas em vez de produzir números arbitrários', () => {
    expect(() => scoreGoalAttention(goal({ priority: 9 }), CLOCK)).toThrow();
    expect(() => scoreGoalAttention(goal({ targetDate: '2026-02-30' }), CLOCK)).toThrow();
    expect(() => scoreGoalAttention(goal({ progressPercent: 101 }), CLOCK)).toThrow();
    expect(() => scoreGoalAttention(goal(), { ...CLOCK, today: '2026-13-01' })).toThrow();
  });
});

describe('consolidação de objetivos', () => {
  it('conta cada objetivo uma vez e separa fatos de métricas calculadas', () => {
    const overview = buildGoalOverview(
      [
        goal({ id: 'a', progressPercent: 20 }),
        goal({ id: 'b', progressPercent: null }),
        goal({ id: 'c', status: 'achieved' }),
        goal({ id: 'd', status: 'paused', areaKey: 'health', areaName: 'Saúde' }),
      ],
      CLOCK,
    );
    expect(overview.counts).toMatchObject({
      active: 2,
      paused: 1,
      achieved: 1,
      inProgress: 1,
      overdue: 0,
      stale: 0,
      total: 4,
    });
    expect(overview.progress).toEqual({ overall: 20, knownCount: 1, activeCount: 2 });
    expect(overview.byArea[0]).toMatchObject({ areaKey: 'career', active: 2, achieved: 1 });
    expect(overview.attention.map((item) => item.id)).toContain('d');
  });

  it('marca atraso e prazos sem inventar dados', () => {
    const overview = buildGoalOverview(
      [
        goal({ id: 'a', targetDate: '2026-11-20' }),
        goal({ id: 'b', targetDate: '2026-11-21' }),
        goal({ id: 'c', targetDate: null }),
      ],
      CLOCK,
      true,
    );
    expect(overview.counts.overdue).toBe(1);
    expect(overview.deadlines.map((item) => item.id)).toEqual(['b']);
    expect(overview.truncated).toBe(true);
  });

  it('calcula a média por área sem amplificar valores nem depender da ordem', () => {
    const ordered = buildGoalOverview(
      [
        goal({ id: 'a', progressPercent: 20 }),
        goal({ id: 'b', progressPercent: 40 }),
        goal({ id: 'c', progressPercent: 60 }),
      ],
      CLOCK,
    );
    expect(ordered.byArea[0]).toMatchObject({ averageProgress: 40, knownProgressCount: 3 });

    const pausedInBetween = buildGoalOverview(
      [
        goal({ id: 'a', progressPercent: 20 }),
        goal({ id: 'b', progressPercent: 40 }),
        goal({ id: 'c', status: 'paused', progressPercent: 90 }),
        goal({ id: 'd', progressPercent: 60 }),
      ],
      CLOCK,
    );
    expect(pausedInBetween.byArea[0]).toMatchObject({
      averageProgress: 40,
      knownProgressCount: 3,
    });
    expect(pausedInBetween.byArea.find((area) => area.areaKey === 'career')?.averageProgress).toBe(
      40,
    );
  });

  it('sinaliza truncamento também quando prazos ou atenção são cortados', () => {
    const overview = buildGoalOverview(
      Array.from({ length: 10 }, (_, index) => goal({ id: `g${index}`, targetDate: '2026-12-01' })),
      CLOCK,
    );
    expect(overview.deadlines).toHaveLength(5);
    expect(overview.attention).toHaveLength(8);
    expect(overview.truncated).toBe(true);
  });

  it('rejeita duplicatas na consolidação', () => {
    expect(() => buildGoalOverview([goal(), goal()], CLOCK)).toThrow(/duplicado/u);
  });
});

describe('marcos e sinais de estudo', () => {
  const milestones = [
    {
      id: 'm1',
      goalId: 'g1',
      title: 'Revisar capítulo',
      dueDate: '2026-11-25',
      status: 'pending' as const,
    },
    {
      id: 'm2',
      goalId: 'g1',
      title: 'Fechar exercícios',
      dueDate: null,
      status: 'in_progress' as const,
    },
    {
      id: 'm3',
      goalId: 'g2',
      title: 'Entregar relatório',
      dueDate: '2026-11-22',
      status: 'completed' as const,
    },
  ];

  it('conta apenas marcos pendentes, uma vez por objetivo', () => {
    expect([...countPendingMilestones(milestones).entries()]).toEqual([['g1', 2]]);
  });

  it('ordena marcos próximos sem incluir concluídos', () => {
    expect(
      buildMilestoneTimeline(milestones, CLOCK.today).map((item) => ({
        id: item.id,
        daysUntilDue: item.daysUntilDue,
      })),
    ).toEqual([{ id: 'm1', daysUntilDue: 4 }]);
  });

  it('soma observações uma única vez e ignora o que está fora do período', () => {
    const signal = summarizeStudySignal(
      [
        { localDate: '2026-11-20', valueNum: 30 },
        { localDate: '2026-11-21', valueNum: 15 },
        { localDate: '2026-11-22', valueNum: 90 },
      ],
      { from: '2026-11-20', to: '2026-11-21' },
    );
    expect(signal).toEqual({ minutes: 45, sessionCount: 2, lastActivityDate: '2026-11-21' });
  });
});
