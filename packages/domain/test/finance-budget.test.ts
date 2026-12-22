import { describe, expect, it } from 'vitest';
import { budgetProgress, effectiveBudgets, monthElapsedFraction } from '../src/finance-budget';

describe('effectiveBudgets', () => {
  const rows = [
    { categoryId: 'a', effectiveFrom: '2026-10', limitCents: 50000 },
    { categoryId: 'a', effectiveFrom: '2026-12', limitCents: 70000 },
    { categoryId: 'b', effectiveFrom: '2026-11', limitCents: 20000 },
    { categoryId: 'b', effectiveFrom: '2026-12', limitCents: 0 },
    { categoryId: 'c', effectiveFrom: '2027-01', limitCents: 10000 },
  ];

  it('usa a linha mais recente que já começou', () => {
    expect(effectiveBudgets(rows, '2026-11')).toEqual([
      { categoryId: 'a', effectiveFrom: '2026-10', limitCents: 50000 },
      { categoryId: 'b', effectiveFrom: '2026-11', limitCents: 20000 },
    ]);
    expect(effectiveBudgets(rows, '2026-12')).toEqual([
      { categoryId: 'a', effectiveFrom: '2026-12', limitCents: 70000 },
    ]);
  });

  it('limite 0 encerra o orçamento e meses futuros não valem antes da hora', () => {
    expect(effectiveBudgets(rows, '2026-12').some((row) => row.categoryId === 'b')).toBe(false);
    expect(effectiveBudgets(rows, '2026-12').some((row) => row.categoryId === 'c')).toBe(false);
    expect(effectiveBudgets(rows, '2027-02').map((row) => row.categoryId)).toEqual(['a', 'c']);
  });

  it('sem linhas não há orçamento e a ordem de entrada não importa', () => {
    expect(effectiveBudgets([], '2026-12')).toEqual([]);
    expect(effectiveBudgets([...rows].reverse(), '2026-12')).toEqual(
      effectiveBudgets(rows, '2026-12'),
    );
  });
});

describe('monthElapsedFraction', () => {
  it('mês passado vale 1, futuro vale 0 e o corrente é proporcional', () => {
    expect(monthElapsedFraction('2026-11', '2026-12-05')).toBe(1);
    expect(monthElapsedFraction('2027-01', '2026-12-05')).toBe(0);
    expect(monthElapsedFraction('2026-12', '2026-12-31')).toBe(1);
    expect(monthElapsedFraction('2026-12', '2026-12-16')).toBeCloseTo(16 / 31);
    expect(monthElapsedFraction('2024-02', '2024-02-15')).toBeCloseTo(15 / 29);
  });
});

describe('budgetProgress', () => {
  it('classifica ok, atenção (>=80%) e estouro (>100%)', () => {
    expect(budgetProgress(7999, 10000, 1).level).toBe('ok');
    expect(budgetProgress(8000, 10000, 1).level).toBe('warning');
    expect(budgetProgress(10000, 10000, 1).level).toBe('warning');
    expect(budgetProgress(10001, 10000, 1)).toMatchObject({ level: 'over', remainingCents: -1 });
  });

  it('projeta o fim do mês só com ritmo confiável e sinaliza risco antes do estouro', () => {
    const early = budgetProgress(1000, 10000, 0.1);
    expect(early.projectedCents).toBeNull();
    expect(early.atRisk).toBe(false);

    const pace = budgetProgress(6000, 10000, 0.5);
    expect(pace.projectedCents).toBe(12000);
    expect(pace.level).toBe('ok');
    expect(pace.atRisk).toBe(true);

    const fine = budgetProgress(2000, 10000, 0.5);
    expect(fine.projectedCents).toBe(4000);
    expect(fine.atRisk).toBe(false);
  });

  it('mês encerrado ou sem gasto não projeta; já estourado não é "em risco"', () => {
    expect(budgetProgress(5000, 10000, 1).projectedCents).toBeNull();
    expect(budgetProgress(0, 10000, 0.5).projectedCents).toBeNull();
    expect(budgetProgress(11000, 10000, 0.5).atRisk).toBe(false);
  });

  it('recusa valores inválidos em vez de calcular algo enganoso', () => {
    expect(() => budgetProgress(-1, 100, 0.5)).toThrow(RangeError);
    expect(() => budgetProgress(1.5, 100, 0.5)).toThrow(RangeError);
    expect(() => budgetProgress(10, 0, 0.5)).toThrow(RangeError);
  });
});
