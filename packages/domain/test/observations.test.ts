import { describe, expect, it } from 'vitest';
import {
  assertObservationRange,
  assertObservationSemantics,
  buildObservationSummary,
  encodeEvidenceJson,
  MAX_OBSERVATION_EVIDENCE,
  observationLocalDate,
  OBSERVATION_SUMMARY_ALGORITHM,
  parseEvidenceJson,
} from '../src/observations';

describe('personal observations domain', () => {
  it('requires confidence for inference', () => {
    expect(() =>
      assertObservationSemantics({ kind: 'inference', confidence: null, sourceId: 'src_manual' }),
    ).toThrow(/confidence/i);
  });

  it('accepts observed_result without confidence', () => {
    expect(() =>
      assertObservationSemantics({
        kind: 'observed_result',
        confidence: null,
        sourceId: 'src_manual',
      }),
    ).not.toThrow();
  });

  it('round-trips evidence json', () => {
    const raw = encodeEvidenceJson([{ type: 'note', id: 'n1', label: 'foto' }]);
    expect(parseEvidenceJson(raw)).toEqual([{ type: 'note', id: 'n1', label: 'foto' }]);
  });

  it('builds summary without fake zeros and with limitations', () => {
    const summary = buildObservationSummary(
      [
        {
          id: 'o1',
          localDate: '2026-11-01',
          kind: 'executed',
          areaId: 'a1',
          areaKey: 'health',
          areaName: 'Saúde',
        },
        {
          id: 'o2',
          localDate: '2026-11-03',
          kind: 'inference',
          areaId: 'a1',
          areaKey: 'health',
          areaName: 'Saúde',
        },
      ],
      { from: '2026-11-01', to: '2026-11-03' },
    );
    expect(summary.algorithmVersion).toBe(OBSERVATION_SUMMARY_ALGORITHM);
    expect(summary.totalObservations).toBe(2);
    expect(summary.coverage.daysInRange).toBe(3);
    expect(summary.coverage.daysWithObservations).toBe(2);
    expect(summary.coverage.missingDays).toBe(1);
    expect(summary.coverage.coveragePercent).toBe(67);
    expect(summary.byKind.executed).toBe(1);
    expect(summary.byKind.inference).toBe(1);
    expect(summary.limitations.some((l) => /zero|imputação/i.test(l))).toBe(true);
    expect(summary.limitations.some((l) => /Inferências/i.test(l))).toBe(true);
  });

  it('reports absence without fabricating observations', () => {
    const summary = buildObservationSummary([], { from: '2026-11-01', to: '2026-11-02' });
    expect(summary.totalObservations).toBe(0);
    expect(summary.coverage.daysWithObservations).toBe(0);
    expect(summary.coverage.coveragePercent).toBe(0);
    expect(summary.limitations[0]).toMatch(/Sem observações/i);
  });
});

describe('recusas', () => {
  it.each([-0.1, 1.1, Number.NaN])('confiança %d fica fora de 0 a 1', (confidence) => {
    expect(() => assertObservationSemantics({ kind: 'inference', confidence })).toThrow(
      'entre 0 e 1',
    );
  });

  it('fonte de inferência exige confiança; cálculo exige a versão do algoritmo', () => {
    const base = { kind: 'observed_result', confidence: null } as const;
    expect(() => assertObservationSemantics({ ...base, sourceId: 'src_inference' })).toThrow();
    expect(() => assertObservationSemantics({ ...base, sourceId: 'src_calculation' })).toThrow(
      'algorithmVersion',
    );
    expect(() =>
      assertObservationSemantics({ ...base, sourceId: 'src_calculation', algorithmVersion: 'v1' }),
    ).not.toThrow();
  });

  it('período invertido ou longo demais', () => {
    expect(() => assertObservationRange('2026-02-02', '2026-02-01')).toThrow('posterior');
    expect(() => assertObservationRange('2026-01-01', '2026-01-11', 10)).toThrow('10 dias');
    expect(assertObservationRange('2026-01-01', '2026-01-10', 10)).toEqual({
      from: '2026-01-01',
      to: '2026-01-10',
    });
  });

  it('evidência acima do limite ou corrompida; vazia não grava nada', () => {
    const many = Array.from({ length: MAX_OBSERVATION_EVIDENCE + 1 }, (_, index) => ({
      type: 'task' as const,
      id: String(index),
    }));
    expect(() => encodeEvidenceJson(many)).toThrow('Máximo');
    expect(encodeEvidenceJson([])).toBeNull();
    expect(() => parseEvidenceJson('{')).toThrow();
    expect(() => parseEvidenceJson('{}')).toThrow();
    expect(() => parseEvidenceJson('[{"id":1}]')).toThrow();
  });
});

it('a data local da observação segue o fuso da conta', () => {
  expect(observationLocalDate('2026-01-02T01:00:00.000Z', 'America/Sao_Paulo')).toBe('2026-01-01');
  expect(() => observationLocalDate('ontem', 'UTC')).toThrow('observedAt');
});

it('o resumo ignora datas fora do período e avisa quando há lacunas', () => {
  const row = (id: string, localDate: string, areaId: string | null) => ({
    id,
    localDate,
    kind: 'observed_result' as const,
    areaId,
    areaKey: areaId,
    areaName: areaId,
  });
  const summary = buildObservationSummary(
    [
      row('1', '2026-01-01', 'a'),
      row('2', '2026-01-01', 'a'),
      row('3', '2026-01-02', null),
      row('4', '2025-12-31', 'a'),
      row('5', 'x', 'a'),
    ],
    { from: '2026-01-01', to: '2026-01-04' },
  );
  expect(summary.coverage).toMatchObject({ daysWithObservations: 2, coveragePercent: 50 });
  expect(summary.byArea.map((area) => [area.areaId, area.observationCount])).toEqual([
    ['a', 2],
    [null, 1],
  ]);
  expect(summary.limitations.join(' ')).toContain('dias sem observação');
});
