import { describe, expect, it } from 'vitest';
import { buildLifeWeek } from '../src/features/review/life-week';

const WEEK = '2026-12-14'; // segunda; fim 2026-12-20
const none = { incomeCents: 0, expenseCents: 0, records: 0 };
const base = {
  weekStart: WEEK,
  financeCurrent: none,
  financePrevious: none,
  budgets: [],
  sessions: [],
  healthObservations: [],
};

describe('buildLifeWeek', () => {
  it('semana sem nada: sem registro, nunca zeros inventados como fato', () => {
    const facts = buildLifeWeek(base);
    expect(facts.finance.hasRecords).toBe(false);
    expect(facts.finance.expenseDeltaCents).toBeNull();
    expect(facts.training).toMatchObject({ sessions: 0, minutes: 0 });
    expect(facts.health).toEqual({ daysWithRecords: 0, metricsLogged: 0 });
  });

  it('finanças: resultado e variação só com registros nas duas semanas', () => {
    const facts = buildLifeWeek({
      ...base,
      financeCurrent: { incomeCents: 100000, expenseCents: 40000, records: 5 },
      financePrevious: { incomeCents: 0, expenseCents: 30000, records: 3 },
    });
    expect(facts.finance).toMatchObject({ netCents: 60000, expenseDeltaCents: 10000 });
    const onlyCurrent = buildLifeWeek({
      ...base,
      financeCurrent: { incomeCents: 0, expenseCents: 500, records: 1 },
    });
    expect(onlyCurrent.finance.expenseDeltaCents).toBeNull();
  });

  it('alertas de orçamento: só atenção, estouro ou ritmo em risco', () => {
    const facts = buildLifeWeek({
      ...base,
      budgets: [
        { categoryId: 'a', level: 'ok', atRisk: false },
        { categoryId: 'b', level: 'warning', atRisk: false },
        { categoryId: 'c', level: 'over', atRisk: false },
        { categoryId: 'd', level: 'ok', atRisk: true },
      ],
    });
    expect(facts.finance.budgetAlerts.map((b) => b.categoryId)).toEqual(['b', 'c', 'd']);
  });

  it('treino: semana revisada contra a anterior, ignorando outras semanas', () => {
    const s = (date: string, minutes: number) => ({
      date,
      durationMinutes: minutes,
      volume: null,
      distanceMeters: null,
    });
    const facts = buildLifeWeek({
      ...base,
      sessions: [
        s('2026-12-14', 30),
        s('2026-12-20', 45),
        s('2026-12-10', 60),
        s('2026-12-21', 99),
      ],
    });
    expect(facts.training).toEqual({
      sessions: 2,
      minutes: 75,
      previousSessions: 1,
      previousMinutes: 60,
    });
  });

  it('saúde: dias distintos e métricas distintas só dentro da semana', () => {
    const facts = buildLifeWeek({
      ...base,
      healthObservations: [
        { date: '2026-12-14', metricKey: 'peso' },
        { date: '2026-12-14', metricKey: 'sono' },
        { date: '2026-12-18', metricKey: 'peso' },
        { date: '2026-12-13', metricKey: 'agua' },
        { date: '2026-12-21', metricKey: 'agua' },
      ],
    });
    expect(facts.health).toEqual({ daysWithRecords: 2, metricsLogged: 2 });
  });
});
