import { describe, expect, it } from 'vitest';
import { parseNotebook } from '../src/features/notebook/parse';
import type { HealthEntry, TrainingEntry } from '../src/features/notebook/types';
import {
  externalIdFor,
  isSavable,
  observationBody,
  stableHash,
  trainingBody,
} from '../src/features/notebook/save';

const TODAY = '2026-12-22';
const training = (text: string) => parseNotebook(text, TODAY).entries[0] as TrainingEntry;
const health = (text: string) => parseNotebook(text, TODAY).entries[0] as HealthEntry;

describe('identificadores de deduplicação', () => {
  it('são determinísticos e cabem no limite de 64 caracteres', () => {
    const t = training('Corrida 5km 30min');
    expect(externalIdFor(t)).toBe(externalIdFor(training('Corrida 5km 30min')));
    expect(externalIdFor(t).length).toBeLessThanOrEqual(64);
    expect(stableHash('a')).not.toBe(stableHash('b'));
  });
  it('treinos diferentes no mesmo dia não colidem; saúde é uma por métrica e dia', () => {
    expect(externalIdFor(training('Corrida 5km 30min'))).not.toBe(
      externalIdFor(training('Corrida 8km 45min')),
    );
    expect(externalIdFor(health('peso 72'))).toBe(externalIdFor(health('peso 73')));
    expect(externalIdFor(health('peso 72'))).not.toBe(externalIdFor(health('sono 8h')));
  });
});

describe('corpos de gravação', () => {
  it('treino respeita os limites do contrato da API', () => {
    const e = training('Corrida 5km 30min rpe 7');
    const body = trainingBody({ ...e, durationMinutes: 30 });
    expect(body).toMatchObject({
      activityType: 'corrida',
      date: TODAY,
      durationMinutes: 30,
      distanceMeters: 5000,
      intensity: 7,
      volume: null,
    });
    expect(body.note.startsWith('Caderno: ')).toBe(true);
    expect(body.note.length).toBeLessThanOrEqual(1000);
  });
  it('observação de saúde guarda o texto original e valor inteiro', () => {
    const body = observationBody(health('peso 72,5'), 'metric-1');
    expect(body).toMatchObject({ metricId: 'metric-1', value: 72500, date: TODAY });
    expect(body.note).toBe('Caderno: peso 72,5');
    expect(Number.isInteger(body.value)).toBe(true);
  });
});

describe('isSavable', () => {
  it('treino sem duração não pode ser salvo até o usuário informar', () => {
    expect(isSavable(training('Supino 3x8 50kg'))).toBe(false);
    expect(isSavable({ ...training('Supino 3x8 50kg'), durationMinutes: 45 })).toBe(true);
    expect(isSavable({ ...training('Supino 3x8 50kg'), durationMinutes: 2000 })).toBe(false);
    expect(isSavable(health('peso 72'))).toBe(true);
  });
});
