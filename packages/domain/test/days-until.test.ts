import { describe, expect, it } from 'vitest';
import {
  buildExecutionRisks,
  calculateProjectActivity,
  chooseNextAction,
  daysUntil,
  type TaskLike,
} from '../src/execution';
import { prioritizeItems, type PrioritizationItem } from '../src/planning';

const TODAY = '2026-11-22';
const task = (over: Partial<TaskLike>): TaskLike => ({
  id: 't',
  title: 't',
  status: 'todo',
  priority: 'medium',
  projectId: null,
  dueDate: null,
  createdAt: '2026-11-01T12:00:00.000Z',
  ...over,
});

describe('distância até o prazo não conta o dia de hoje', () => {
  it('hoje é zero, amanhã é um e ontem é negativo', () => {
    expect(['2026-11-21', TODAY, '2026-11-23', null].map((d) => daysUntil(d, TODAY))).toEqual([
      -1,
      0,
      1,
      null,
    ]);
  });

  it.each([
    [TODAY, ['DUE_TODAY'], 'vence hoje'],
    ['2026-11-25', ['DUE_SOON'], 'disponível'],
    ['2026-11-26', [], 'disponível'],
  ])('próxima ação com prazo %s: %j', (dueDate, reasonCodes, text) => {
    const action = chooseNextAction(
      [{ task: task({ dueDate }), project: null, dependencyState: 'none', overdue: false }],
      TODAY,
    );
    expect(action?.reasonCodes).toEqual(reasonCodes);
    expect(action?.explanation).toContain(text);
  });

  it.each([
    ['2026-11-19', 'low'],
    ['2026-11-18', 'medium'],
    ['2026-11-08', 'medium'],
    ['2026-11-07', 'high'],
  ])('risco de tarefa vencida em %s é %s (limites de 3 e 14 dias)', (dueDate, severity) => {
    const [risk] = buildExecutionRisks({
      date: TODAY,
      projects: [],
      tasks: [task({ dueDate })],
      milestones: [],
      dependencyIdsByTask: {},
      statusByTaskId: {},
    });
    expect(risk?.severity).toBe(severity);
  });

  it.each([
    ['2026-11-22', 0, 'active'],
    ['2026-11-08', 14, 'active'],
    ['2026-11-07', 15, 'stalled'],
  ])('projeto mexido em %s está há %d dia(s) sem atividade (%s)', (date, days, state) => {
    const activity = calculateProjectActivity(
      { status: 'active', updatedAt: `${date}T12:00:00.000Z`, completedAt: null },
      [],
      TODAY,
    );
    expect(activity).toMatchObject({ daysSinceActivity: days, state });
  });

  it('priorização: atrasada é mais urgente que a de hoje, e o texto diz o atraso', () => {
    const item = (id: string, dueDate: string): PrioritizationItem => ({
      id,
      title: id,
      kind: 'goal',
      declaredPriority: 3,
      importance: 3,
      dueDate,
      progressPercent: null,
      pendingDependencies: 0,
      minutes: null,
      availableMinutes: 0,
      risk: 0,
      contribution: 0,
      today: TODAY,
    });
    const ranked = prioritizeItems([item('hoje', TODAY), item('atrasada', '2026-11-19')]);
    expect(ranked.map((entry) => entry.id)).toEqual(['atrasada', 'hoje']);
    const texts = JSON.stringify(ranked);
    expect(texts).toContain('Vencido há 3 dia(s).');
    expect(texts).toContain('Vence hoje.');
  });
});
