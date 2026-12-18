import { describe, expect, it } from 'vitest';
import {
  createGoalRequestSchema,
  dashboardStudiesQuerySchema,
  listSessionsQuerySchema,
  seriesQuerySchema,
  studySessionDtoSchema,
} from '../src/studies';

describe('contratos de Estudos', () => {
  it('rejeita datas de calendário impossíveis', () => {
    expect(studySessionDtoSchema.safeParse({ localDate: '2026-02-30' }).success).toBe(false);
    expect(
      dashboardStudiesQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success,
    ).toBe(false);
    expect(
      dashboardStudiesQuerySchema.safeParse({ from: '2026-02-28', to: '2026-03-01' }).success,
    ).toBe(true);
  });

  it('rejeita parâmetros de consulta desconhecidos', () => {
    expect(listSessionsQuerySchema.safeParse({ limit: '10', offset: '5' }).success).toBe(false);
    expect(
      seriesQuerySchema.safeParse({ from: '2026-01-01', to: '2026-01-31', foo: '1' }).success,
    ).toBe(false);
  });

  it('valida a meta de minutos e a ordem das datas', () => {
    expect(
      createGoalRequestSchema.safeParse({
        title: 'Estudar',
        targetMinutes: 600,
        startDate: '2026-11-01',
        targetDate: '2026-11-30',
      }).success,
    ).toBe(true);
    expect(
      createGoalRequestSchema.safeParse({
        title: 'Estudar',
        targetMinutes: 0,
      }).success,
    ).toBe(false);
    expect(
      createGoalRequestSchema.safeParse({
        title: 'Estudar',
        targetMinutes: 600,
        startDate: '2026-12-01',
        targetDate: '2026-11-30',
      }).success,
    ).toBe(false);
  });
});
