import { describe, expect, it } from 'vitest';
import {
  checkInDays,
  compareWindows,
  dailySeries,
  weekStartOf,
  weekStreak,
  weeklyBuckets,
} from '../src/features/insights/insights';

const TODAY = '2026-12-23'; // quarta-feira

const session = (date: string, minutes = 30, extra = {}) => ({
  date,
  durationMinutes: minutes,
  volume: null,
  distanceMeters: null,
  ...extra,
});

describe('semanas', () => {
  it('segunda-feira ISO, inclusive para domingo e virada de ano', () => {
    expect(weekStartOf('2026-12-23')).toBe('2026-12-21');
    expect(weekStartOf('2026-12-21')).toBe('2026-12-21');
    expect(weekStartOf('2026-12-27')).toBe('2026-12-21');
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28');
  });

  it('buckets: 8 semanas, vazias incluídas, soma só o que existe', () => {
    const b = weeklyBuckets(
      [
        session('2026-12-21', 30, { volume: 1000 }),
        session('2026-12-22', 45, { distanceMeters: 5000 }),
        session('2026-12-22', 20),
        session('2026-12-14', 60),
      ],
      TODAY,
    );
    expect(b).toHaveLength(8);
    expect(b[7]).toMatchObject({
      weekStart: '2026-12-21',
      sessions: 3,
      minutes: 95,
      volume: 1000,
      distanceMeters: 5000,
      activeDays: 2,
    });
    expect(b[6]).toMatchObject({ weekStart: '2026-12-14', sessions: 1, minutes: 60 });
    expect(b[0]?.sessions).toBe(0);
  });

  it('sessões fora da janela são ignoradas', () => {
    const b = weeklyBuckets([session('2020-01-01'), session('2027-06-01')], TODAY);
    expect(b.every((x) => x.sessions === 0)).toBe(true);
  });
});

describe('sequência de semanas', () => {
  it('conta semanas consecutivas até a corrente', () => {
    const b = weeklyBuckets(
      [session('2026-12-21'), session('2026-12-15'), session('2026-12-08')],
      TODAY,
    );
    expect(weekStreak(b)).toBe(3);
  });
  it('semana corrente ainda vazia não zera a sequência', () => {
    const b = weeklyBuckets([session('2026-12-15'), session('2026-12-08')], TODAY);
    expect(weekStreak(b)).toBe(2);
  });
  it('buraco quebra a sequência; sem sessões é zero', () => {
    const b = weeklyBuckets([session('2026-12-21'), session('2026-12-08')], TODAY);
    expect(weekStreak(b)).toBe(1);
    expect(weekStreak(weeklyBuckets([], TODAY))).toBe(0);
  });
});

describe('tendência (7 dias vs 7 anteriores)', () => {
  const obs = (dates: string[], value: number) => dates.map((date) => ({ date, value }));
  const recent = ['2026-12-23', '2026-12-22', '2026-12-20'];
  const previous = ['2026-12-15', '2026-12-14', '2026-12-12'];

  it('detecta alta, queda e estabilidade', () => {
    expect(compareWindows([...obs(recent, 80), ...obs(previous, 70)], TODAY)?.direction).toBe('up');
    expect(compareWindows([...obs(recent, 60), ...obs(previous, 70)], TODAY)?.direction).toBe(
      'down',
    );
    expect(compareWindows([...obs(recent, 70.5), ...obs(previous, 70)], TODAY)?.direction).toBe(
      'flat',
    );
  });
  it('sem dados suficientes é nulo, nunca um palpite', () => {
    expect(compareWindows(obs(recent, 80), TODAY)).toBeNull();
    expect(
      compareWindows([...obs(recent.slice(0, 2), 80), ...obs(previous, 70)], TODAY),
    ).toBeNull();
  });
  it('calcula médias e delta exatos', () => {
    const t = compareWindows([...obs(recent, 80), ...obs(previous, 70)], TODAY);
    expect(t).toMatchObject({ recentAverage: 80, previousAverage: 70, delta: 10 });
  });
});

describe('check-in e série diária', () => {
  it('conta dias distintos na janela', () => {
    expect(checkInDays(['2026-12-23', '2026-12-23', '2026-12-20', '2026-12-10'], TODAY)).toBe(2);
    expect(checkInDays([], TODAY)).toBe(0);
  });
  it('série diária fica com o último valor do dia e em ordem', () => {
    expect(
      dailySeries([
        { date: '2026-12-22', value: 5 },
        { date: '2026-12-20', value: 1 },
        { date: '2026-12-22', value: 9 },
      ]),
    ).toEqual([
      { date: '2026-12-20', value: 1 },
      { date: '2026-12-22', value: 9 },
    ]);
  });
});
