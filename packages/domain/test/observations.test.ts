import { describe, expect, it } from 'vitest';
import {
  assertObservationSemantics,
  buildObservationSummary,
  encodeEvidenceJson,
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
