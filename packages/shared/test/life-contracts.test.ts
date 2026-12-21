import { describe, expect, it } from 'vitest';
import {
  createFinanceTransactionSchema,
  createHealthObservationSchema,
  createReadingMaterialSchema,
  createTimeEntrySchema,
  lifeImportCommitRequestSchema,
  lifeImportPreviewRequestSchema,
  lifePeriodQuerySchema,
  updateFinanceTransactionSchema,
  updateTimeEntrySchema,
} from '../src/life';

describe('contratos da camada de dados pessoais', () => {
  it('rejeita campos desconhecidos e valores fora da faixa', () => {
    expect(
      createFinanceTransactionSchema.safeParse({
        accountId: 'acc-1',
        kind: 'expense',
        amountCents: 100,
        date: '2026-11-01',
        description: 'Despesa',
        extra: 1,
      }).success,
    ).toBe(false);
    expect(
      createFinanceTransactionSchema.safeParse({
        accountId: 'acc-1',
        kind: 'expense',
        amountCents: 10.5,
        date: '2026-11-01',
        description: 'Despesa',
      }).success,
    ).toBe(false);
    expect(
      createHealthObservationSchema.safeParse({ metricId: 'm', date: '2026-02-30', value: 1 })
        .success,
    ).toBe(false);
    expect(createReadingMaterialSchema.safeParse({ title: '', totalPages: 0 }).success).toBe(false);
  });

  it('valida intervalo de tempo e correção parcial', () => {
    expect(
      createTimeEntrySchema.safeParse({
        date: '2026-11-01',
        startAt: '2026-11-01T09:00:00.000Z',
        endAt: '2026-11-01T10:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      createTimeEntrySchema.safeParse({
        date: '2026-11-01',
        startAt: '2026-11-01T10:00:00.000Z',
        endAt: '2026-11-01T09:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      updateTimeEntrySchema.safeParse({ durationMinutes: 45, correctionNote: 'ajuste' }).success,
    ).toBe(true);
    expect(updateTimeEntrySchema.safeParse({ startAt: '2026-11-01T09:00:00.000Z' }).success).toBe(
      false,
    );
    expect(updateFinanceTransactionSchema.safeParse({ amountCents: -1 }).success).toBe(false);
  });

  it('exige confirmação explícita e limita importação e consulta', () => {
    const base = { domain: 'finance_transactions', format: 'csv', content: 'a,b\n1,2' };
    expect(lifeImportPreviewRequestSchema.safeParse(base).success).toBe(true);
    expect(lifeImportCommitRequestSchema.safeParse(base).success).toBe(false);
    expect(lifeImportCommitRequestSchema.safeParse({ ...base, confirm: true }).success).toBe(true);
    expect(
      lifeImportPreviewRequestSchema.safeParse({ ...base, content: 'x'.repeat(12_001) }).success,
    ).toBe(false);
    expect(lifePeriodQuerySchema.safeParse({ from: '2026-11-02', to: '2026-11-01' }).success).toBe(
      false,
    );
    expect(
      lifePeriodQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-30', offset: 10 }).success,
    ).toBe(false);
    expect(
      lifePeriodQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-30', limit: 201 }).success,
    ).toBe(false);
  });
});
