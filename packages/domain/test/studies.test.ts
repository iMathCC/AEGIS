import { describe, expect, it } from 'vitest';
import {
  assertClientKey,
  assertDateRange,
  assertIanaTimezone,
  assertResultSize,
  assertSnapshotField,
  buildDailySeries,
  buildWeeklySeries,
  canonicalIdempotencyKey,
  dayCount,
  buildCourseBreakdown,
  calculateGoalProgress,
  compareStudyPeriods,
  decodeCursor,
  DomainError,
  encodeKeyPart,
  GOAL_PROGRESS_ALGORITHM,
  localDateFor,
  localDayStart,
  localPeriodBounds,
  makeCursor,
  MAX_SERIES_DAYS,
  mirrorFor,
  summarizeStudyMinutes,
  weekStartFor,
  RESULT_BODY_MAX_BYTES,
  shiftLocalDate,
} from '../src';

const NOW = Date.parse('2026-11-21T02:30:00.000Z');

describe('tempo local e timezone IANA', () => {
  it('calcula local_date no fuso do usuário, nunca no do servidor', () => {
    expect(localDateFor(NOW, 'America/Sao_Paulo')).toBe('2026-11-20');
    expect(localDateFor(NOW, 'UTC')).toBe('2026-11-21');
    expect(localDateFor(NOW, 'Asia/Tokyo')).toBe('2026-11-21');
  });

  it('rejeita timezone inválida', () => {
    expect(() => assertIanaTimezone('Marte/Fobos')).toThrow(DomainError);
    expect(assertIanaTimezone('Europe/Lisbon')).toBe('Europe/Lisbon');
  });

  it('conta dias inclusive e limita o intervalo', () => {
    expect(dayCount('2026-11-20', '2026-11-22')).toBe(3);
    expect(dayCount('2026-11-22', '2026-11-20')).toBe(0);
    expect(() => assertDateRange({ from: '2026-01-01', to: '2028-01-01' })).toThrow(/limite/);
    expect(MAX_SERIES_DAYS).toBe(366);
  });
});

describe('séries sob demanda', () => {
  const samples = [
    { localDate: '2026-11-18', valueNum: 30 },
    { localDate: '2026-11-18', valueNum: 15 },
    { localDate: '2026-11-20', valueNum: 50 },
    { localDate: '2026-11-25', valueNum: 10 },
  ];
  const range = { from: '2026-11-18', to: '2026-11-21' };

  it('preenche lacunas com null explícito e soma amostras do dia', () => {
    const points = buildDailySeries(samples, range);
    expect(points).toEqual([
      { date: '2026-11-18', value: 45, sampleCount: 2 },
      { date: '2026-11-19', value: null, sampleCount: 0 },
      { date: '2026-11-20', value: 50, sampleCount: 1 },
      { date: '2026-11-21', value: null, sampleCount: 0 },
    ]);
  });

  it('ignora amostras fora do intervalo e agrupa por semana iniciando na segunda', () => {
    expect(weekStartFor('2026-11-21')).toBe('2026-11-16');
    expect(weekStartFor('2026-11-22')).toBe('2026-11-16');
    expect(weekStartFor('2026-11-23')).toBe('2026-11-23');
    expect(buildWeeklySeries(samples, range)).toEqual([
      { date: '2026-11-16', value: 95, sampleCount: 3 },
    ]);
  });

  it('resume minutos, sessões, dias e média', () => {
    expect(summarizeStudyMinutes(samples)).toEqual({
      totalMinutes: 105,
      sessionCount: 4,
      daysStudied: 3,
      averageMinutes: 26.25,
    });
    expect(summarizeStudyMinutes([]).averageMinutes).toBeNull();
  });
});

describe('chave idempotente canônica', () => {
  it('codifica cada parte de forma injetiva', () => {
    expect(encodeKeyPart('a|b')).toBe('a%7Cb');
    expect(encodeKeyPart('100%')).toBe('100%25');
    expect(encodeKeyPart('a b')).toBe('a%20b');
  });

  it('gera chaves distintas para tuplos distintos', () => {
    const key = canonicalIdempotencyKey('user|1', 'post', '/api/v1/x', 'a b');
    expect(key).toBe('v1|user%7C1|POST|%2Fapi%2Fv1%2Fx|a%20b');
    expect(canonicalIdempotencyKey('user', '1|post', '/x', 'a')).not.toBe(key);
    expect(canonicalIdempotencyKey('user', 'POST', '/x', 'a')).not.toBe(key);
  });

  it('valida a chave do cliente', () => {
    expect(assertClientKey('chave-123')).toBe('chave-123');
    expect(() => assertClientKey('  espaços  ')).toThrow(DomainError);
    expect(() => assertClientKey('linha\nquebrada')).toThrow(DomainError);
    expect(() => assertClientKey(null)).toThrow(DomainError);
  });
});

describe('cursor e snapshots', () => {
  it('codifica e decodifica cursor opaco', () => {
    const cursor = makeCursor('2026-11-21T12:00:00.000Z', 'session-1');
    expect(cursor).not.toContain('session-1');
    expect(decodeCursor(cursor)).toBe('2026-11-21T12:00:00.000Z\u0000session-1');
    expect(() => decodeCursor('???')).toThrow(DomainError);
  });

  it('diferencia chave ausente de null explícito no snapshot', () => {
    const persisted = { courseId: null, durationMinutes: 30 };
    expect(() => assertSnapshotField({ durationMinutes: 30 }, persisted, 'courseId')).toThrow(
      /ausente/,
    );
    expect(() =>
      assertSnapshotField({ courseId: null, durationMinutes: 30 }, persisted, 'courseId'),
    ).not.toThrow();
    expect(() => assertSnapshotField({ courseId: null }, persisted, 'courseId')).not.toThrow();
  });

  it('rejeita snapshot divergente da entidade persistida', () => {
    expect(() =>
      assertSnapshotField({ durationMinutes: 31 }, { durationMinutes: 30 }, 'durationMinutes'),
    ).toThrow(/divergente/);
  });
});

describe('limites de resultado e espelho', () => {
  it('aborta quando o resultado excede o limite', () => {
    expect(() => assertResultSize('x'.repeat(RESULT_BODY_MAX_BYTES))).not.toThrow();
    expect(() => assertResultSize('x'.repeat(RESULT_BODY_MAX_BYTES + 1))).toThrow(
      /RESULT_STORE_TOO_LARGE/,
    );
  });

  it('omite somente o espelho quando o corpo é grande', () => {
    expect(mirrorFor('{"a":1}')).toEqual({ mirror: '{"a":1}', bodyOmitted: false });
    const large = 'x'.repeat(9000);
    expect(mirrorFor(large)).toEqual({ mirror: 'null', bodyOmitted: true });
  });
});

describe('indicadores derivados', () => {
  it('rejeita intervalo com a data inicial posterior à final', () => {
    expect(() => assertDateRange({ from: '2026-11-30', to: '2026-11-01' })).toThrow(DomainError);
    expect(assertDateRange({ from: '2026-11-01', to: '2026-11-30' })).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('desloca datas locais sem depender do fuso do servidor e rejeita datas impossíveis', () => {
    expect(shiftLocalDate('2026-02-28', 1)).toBe('2026-03-01');
    expect(shiftLocalDate('2026-01-01', -1)).toBe('2025-12-31');
    expect(() => shiftLocalDate('2026-02-30', 1)).toThrow(DomainError);
  });

  it('agrupa minutos por curso sem criar zero para curso sem registro', () => {
    expect(
      buildCourseBreakdown([
        { courseId: 'a', minutes: 20, sessionCount: 1 },
        { courseId: 'b', minutes: 50, sessionCount: 2 },
        { courseId: 'a', minutes: 10, sessionCount: 1 },
        { courseId: null, minutes: 15, sessionCount: 1 },
      ]),
    ).toEqual([
      { courseId: 'b', minutes: 50, sessionCount: 2 },
      { courseId: 'a', minutes: 30, sessionCount: 2 },
      { courseId: null, minutes: 15, sessionCount: 1 },
    ]);
    expect(() => buildCourseBreakdown([{ courseId: 'a', minutes: -1, sessionCount: 1 }])).toThrow(
      /inválidos/,
    );
  });

  it('compara períodos sem inventar variação quando a base é zero', () => {
    const current = { totalMinutes: 120, sessionCount: 3, daysStudied: 3, averageMinutes: 40 };
    const previous = { totalMinutes: 60, sessionCount: 2, daysStudied: 2, averageMinutes: 30 };
    const comparison = compareStudyPeriods(current, previous);
    expect(comparison.totalMinutes).toEqual({
      current: 120,
      previous: 60,
      difference: 60,
      changePercent: 100,
    });
    expect(comparison.sessionCount.changePercent).toBe(50);
    expect(compareStudyPeriods(current, { ...previous, totalMinutes: 0 }).totalMinutes).toEqual({
      current: 120,
      previous: 0,
      difference: 120,
      changePercent: null,
    });
  });
});

describe('progresso de metas', () => {
  const base = {
    status: 'active' as const,
    manualProgress: null,
    progressMode: 'metrics' as const,
  };

  it('calcula progresso ponderado de minutos acumulados e limita a 100%', () => {
    const progress = calculateGoalProgress({
      ...base,
      metrics: [
        { baselineValue: 0, targetValue: 100, direction: 'increase', currentValue: 50, weight: 3 },
        { baselineValue: 0, targetValue: 100, direction: 'increase', currentValue: 100, weight: 1 },
      ],
    });
    expect(progress.percent).toBe(62.5);
    expect(progress.basis).toBe('metrics');
    expect(progress.algorithmVersion).toBe(GOAL_PROGRESS_ALGORITHM);
    expect(progress.achieved).toBe(false);

    expect(
      calculateGoalProgress({
        ...base,
        metrics: [{ baselineValue: 0, targetValue: 100, direction: 'increase', currentValue: 180 }],
      }),
    ).toMatchObject({ percent: 100, achieved: true });
  });

  it('reduz o progresso quando a meta é de diminuir e ignora dados insuficientes', () => {
    expect(
      calculateGoalProgress({
        ...base,
        metrics: [{ baselineValue: 100, targetValue: 0, direction: 'decrease', currentValue: 75 }],
      }).percent,
    ).toBe(25);
    expect(
      calculateGoalProgress({
        ...base,
        metrics: [
          { baselineValue: null, targetValue: 100, direction: 'increase', currentValue: 50 },
          { baselineValue: 0, targetValue: 100, direction: 'maintain', currentValue: 50 },
        ],
      }),
    ).toEqual({
      percent: null,
      basis: 'unavailable',
      algorithmVersion: null,
      achieved: false,
    });
  });

  it('usa progresso manual quando não há métrica calculável e respeita status', () => {
    expect(
      calculateGoalProgress({
        ...base,
        progressMode: 'hybrid',
        manualProgress: 40,
        metrics: [],
      }),
    ).toMatchObject({ percent: 40, basis: 'manual' });
    expect(calculateGoalProgress({ ...base, status: 'achieved', metrics: [] })).toMatchObject({
      percent: 100,
      basis: 'status',
      achieved: true,
    });
    expect(calculateGoalProgress({ ...base, status: 'cancelled', metrics: [] }).percent).toBeNull();
  });
});

describe('limites do dia local em UTC', () => {
  it.each([
    ['America/Sao_Paulo', '2026-12-26', '2026-12-26T03:00:00.000Z'],
    ['America/Sao_Paulo', '2026-01-01', '2026-01-01T03:00:00.000Z'],
    // Horário de verão antigo: o dia começou à 1h.
    ['America/Sao_Paulo', '2018-11-04', '2018-11-04T03:00:00.000Z'],
    ['America/New_York', '2026-03-08', '2026-03-08T05:00:00.000Z'],
    ['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000Z'],
    ['Asia/Kolkata', '2026-12-26', '2026-12-25T18:30:00.000Z'],
    ['Pacific/Auckland', '2026-12-26', '2026-12-25T11:00:00.000Z'],
    ['UTC', '2026-12-26', '2026-12-26T00:00:00.000Z'],
  ])('%s %s começa em %s', (timezone, date, expected) => {
    const start = localDayStart(date, timezone);
    expect(start).toBe(expected);
    expect(localDateFor(Date.parse(start), timezone)).toBe(date);
    expect(localDateFor(Date.parse(start) - 1, timezone)).toBe(shiftLocalDate(date, -1));
  });

  it('o período fechado vira [início, fim) sem buraco nem sobreposição', () => {
    const year = localPeriodBounds('2025-12-31', '2025-12-31', 'America/Sao_Paulo');
    const next = localPeriodBounds('2026-01-01', '2026-01-01', 'America/Sao_Paulo');
    expect(year.end).toBe(next.start);
  });
});
