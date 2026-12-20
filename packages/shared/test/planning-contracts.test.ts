import { describe, expect, it } from 'vitest';
import {
  capacityResultDtoSchema,
  createCycleRequestSchema,
  createScenarioRequestSchema,
  createVisionRequestSchema,
  prioritizationQuerySchema,
  saveCapacityProfileRequestSchema,
  scenarioChangeDtoSchema,
  strategyDashboardDtoSchema,
  updateQuarterlyReviewRequestSchema,
  updateVisionRequestSchema,
} from '../src/planning';

describe('contratos de estratégia e planejamento', () => {
  it('rejeita campos desconhecidos e valores fora da faixa', () => {
    expect(
      createVisionRequestSchema.safeParse({ statement: 'Minha visão', extra: 1 }).success,
    ).toBe(false);
    expect(createVisionRequestSchema.safeParse({ horizonYears: 0 }).success).toBe(false);
    expect(updateVisionRequestSchema.safeParse({ changeNote: 'sem alteração' }).success).toBe(
      false,
    );
    expect(
      saveCapacityProfileRequestSchema.safeParse({
        weeklyMinutes: 10_001,
        contingencyPercent: 10,
        allocations: [],
      }).success,
    ).toBe(false);
    expect(
      saveCapacityProfileRequestSchema.safeParse({
        weeklyMinutes: 600,
        contingencyPercent: 10,
        allocations: [],
        unavailability: [{ from: '2026-11-23', to: '2026-11-22' }],
      }).success,
    ).toBe(false);
    expect(scenarioChangeDtoSchema.safeParse({ type: 'delete_all_goals', value: 1 }).success).toBe(
      false,
    );
  });

  it('valida períodos de ciclo e reflexões opcionais', () => {
    expect(
      createCycleRequestSchema.safeParse({
        name: 'Ciclo 1',
        startDate: '2026-11-23',
        endDate: '2026-11-22',
      }).success,
    ).toBe(false);
    expect(
      createCycleRequestSchema.safeParse({
        name: 'Ciclo 1',
        startDate: '2026-11-23',
        endDate: '2026-12-20',
        goalIds: ['goal-1'],
        priorityGoalIds: ['goal-1'],
      }).success,
    ).toBe(true);
    expect(updateQuarterlyReviewRequestSchema.safeParse({}).success).toBe(false);
    expect(
      updateQuarterlyReviewRequestSchema.safeParse({ reflections: { learned: 'Aprendi.' } })
        .success,
    ).toBe(true);
  });

  it('aceita data de referência explícita para priorização determinística', () => {
    expect(prioritizationQuerySchema.parse({ asOf: '2026-11-22' })).toEqual({
      asOf: '2026-11-22',
    });
    expect(prioritizationQuerySchema.safeParse({ extra: 'x' }).success).toBe(false);
  });

  it('mantém allowlist rígida no painel integrado', () => {
    const base = {
      date: '2026-11-22',
      timezone: 'UTC',
      vision: null,
      areas: [],
      availableAreas: [],
      availableGoals: [],
      strategicGoals: [],
      currentCycle: null,
      cycles: [],
      capacity: null,
      prioritization: null,
      scenarios: [],
      reviews: [],
      intelligence: null,
      truncated: false,
      generatedAt: '2026-11-22T12:00:00.000Z',
    };
    expect(strategyDashboardDtoSchema.safeParse(base).success).toBe(true);
    const parsed = strategyDashboardDtoSchema.parse({ ...base, secret: 'x' });
    expect(parsed).not.toHaveProperty('secret');
    expect(capacityResultDtoSchema.safeParse({ ...base }).success).toBe(false);
    expect(createScenarioRequestSchema.safeParse({ name: 'Cenário', changes: [] }).success).toBe(
      false,
    );
  });
});
