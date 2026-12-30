import { describe, expect, it } from 'vitest';
import {
  habitClock,
  habitDayState as stateOn,
  habitMonthScore,
  habitRuleFor,
  habitScore,
  isHabitMonthOpen,
  monthDays,
  tallyHabit,
  type HabitDayState,
  type HabitTally,
  weekdayOf,
} from '../src/habits';

const habitDayState = (
  date: string,
  today: string,
  period: Parameters<typeof stateOn>[3],
  rest: number[],
  log: Parameters<typeof stateOn>[5],
) => stateOn(date, weekdayOf(date), habitClock(today), period, rest, log);

const span = { startDate: '2027-03-02', endDate: null };
const tally = (weight: number, done: number, missed: number, remaining: number): HabitTally => ({
  weight,
  done,
  missed,
  remaining,
});

describe('estado do dia', () => {
  const today = '2027-03-18';
  const state = (date: string, log?: 'done' | 'missed' | 'excused', rest: number[] = [0]) =>
    habitDayState(date, today, span, rest, log);

  it('separa período, folga, resposta e prazo de dois dias', () => {
    expect(state('2027-03-01', 'done')).toBe('inactive');
    expect(state('2027-03-14')).toBe('rest'); // domingo
    expect(state('2027-03-14', 'done')).toBe('done');
    expect(state('2027-03-15')).toBe('missed');
    expect(state('2027-03-16')).toBe('pending');
    expect(state('2027-03-17')).toBe('pending');
    expect(state('2027-03-18')).toBe('open');
    expect(state('2027-03-19')).toBe('upcoming');
    expect(state('2027-03-15', 'excused')).toBe('excused');
  });

  it('respeita o encerramento, inclusive o próprio dia', () => {
    const ended = { startDate: '2027-03-01', endDate: '2027-03-10' };
    expect(habitDayState('2027-03-10', today, ended, [], 'done')).toBe('done');
    expect(habitDayState('2027-03-11', today, ended, [], undefined)).toBe('inactive');
  });

  it('o prazo atravessa a virada do mês', () => {
    expect(
      habitDayState(
        '2027-02-28',
        '2027-03-02',
        { ...span, startDate: '2027-02-01' },
        [],
        undefined,
      ),
    ).toBe('pending');
  });
});

describe('mês', () => {
  it('conta os dias, inclusive em ano bissexto', () => {
    expect(monthDays('2027-02')).toHaveLength(28);
    expect(monthDays('2028-02').at(-1)).toBe('2028-02-29');
  });

  it('fica aberto até o dia 5 do mês seguinte, também na virada do ano', () => {
    expect(isHabitMonthOpen('2026-12', '2027-01-05')).toBe(true);
    expect(isHabitMonthOpen('2026-12', '2027-01-06')).toBe(false);
    expect(isHabitMonthOpen('2027-01', '2027-02-05')).toBe(true);
    expect(isHabitMonthOpen('2027-05', '2027-03-01')).toBe(true);
  });

  it('usa a regra mais recente que já começou', () => {
    const rules = [
      { effectiveFrom: '2027-03', weight: 2, restDays: [] },
      { effectiveFrom: '2027-01', weight: 1, restDays: [0] },
    ];
    expect(habitRuleFor(rules, '2027-02')?.weight).toBe(1);
    expect(habitRuleFor(rules, '2027-04')?.weight).toBe(2);
    expect(habitRuleFor(rules, '2026-12')?.weight).toBe(1);
    expect(habitRuleFor([], '2027-01')).toBeUndefined();
  });
});

describe('nota', () => {
  it('folga não entra; pendente, hoje e futuro ficam como dias restantes', () => {
    const states: HabitDayState[] = [
      'done',
      'missed',
      'excused',
      'rest',
      'pending',
      'open',
      'upcoming',
      'inactive',
    ];
    expect(tallyHabit(2, states)).toEqual(tally(2, 1, 1, 3));
  });

  it('pondera pelo peso: um hábito abandonado com peso 2 derruba a nota para 6', () => {
    const month = [tally(1, 31, 0, 0), tally(1, 27, 0, 0), tally(2, 0, 27, 0), tally(1, 27, 0, 0)];
    expect(habitMonthScore(month)).toEqual({ score: 6, best: 6, projected: null });
  });

  it('calcula nota, teto e faixa do mês em andamento', () => {
    const result = habitMonthScore([
      tally(1, 16, 2, 13),
      tally(1, 12, 3, 12),
      tally(2, 12, 3, 12),
      tally(1, 14, 1, 11),
    ]);
    expect(result.score).toBe(8.4);
    expect(result.best).toBe(9.1);
    expect(result.projected).toEqual({ low: 8.2, high: 8.7 });
  });

  it('não projeta com menos de sete dias respondidos nem inventa nota sem resposta', () => {
    expect(habitMonthScore([tally(1, 6, 0, 25)]).projected).toBeNull();
    expect(habitMonthScore([tally(1, 0, 0, 31)])).toEqual({
      score: null,
      best: 10,
      projected: null,
    });
    expect(habitMonthScore([])).toEqual({ score: null, best: null, projected: null });
    expect(habitScore(tally(1, 0, 0, 5))).toBeNull();
    expect(habitScore(tally(1, 12, 3, 0))).toBe(8);
  });

  it('começo perfeito ainda mostra incerteza e nunca passa do teto', () => {
    const { projected, best } = habitMonthScore([tally(1, 10, 0, 21)]);
    expect(best).toBe(10);
    expect(projected?.high).toBe(10);
    expect(projected?.low).toBeLessThan(10);
  });

  it('a faixa não desce abaixo do que já está garantido', () => {
    expect(habitMonthScore([tally(1, 0, 10, 5)]).projected?.low).toBe(0);
  });
});
