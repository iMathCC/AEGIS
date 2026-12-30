import { describe, expect, it } from 'vitest';
import { periodRange, projectBooks, quarterOf, targetOutlook } from '../src/progress';

const MARCH = { from: '2027-03-01', to: '2027-03-31' };

describe('períodos', () => {
  it('mês e trimestre, com bissexto e fim de ano', () => {
    expect(periodRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange('2027-T1')).toEqual({ from: '2027-01-01', to: '2027-03-31' });
    expect(periodRange('2027-T4')).toEqual({ from: '2027-10-01', to: '2027-12-31' });
    expect(['2027-01', '2027-03', '2027-04', '2027-12'].map(quarterOf)).toEqual([
      '2027-T1',
      '2027-T1',
      '2027-T2',
      '2027-T4',
    ]);
  });
});

describe('situação da meta', () => {
  const at = (value: number, target: number, today = '2027-03-18') =>
    targetOutlook(value, target, MARCH, today);

  it('projeta pelo ritmo e classifica', () => {
    expect(at(5, 8)).toMatchObject({ status: 'on', remaining: 3, daysLeft: 14 });
    expect(at(5, 8).projected).toBeCloseTo(8.61, 2);
    expect(at(4, 8).status).toBe('below');
    expect(at(6, 8).status).toBe('above');
    expect(at(56, 100).status).toBe('near');
  });

  it('cumprida, encerrada, cedo e futura', () => {
    expect(at(8, 8)).toEqual({ projected: null, status: 'met', remaining: null, daysLeft: 14 });
    expect(at(7, 8, '2027-04-01').status).toBe('missed');
    expect(at(8, 8, '2027-04-01').status).toBe('met');
    expect(at(1, 8, '2027-03-06')).toMatchObject({ status: 'early', projected: null });
    expect(at(1, 8, '2027-03-07').projected).not.toBeNull();
    expect(at(0, 8, '2027-02-10')).toMatchObject({ status: 'early', daysLeft: 31 });
    expect(at(0, 8, '2027-03-31').daysLeft).toBe(1);
  });
});

describe('projeção de livros', () => {
  const plan = [8, 7, 7, 8];
  it('compara com o plano previsto para hoje', () => {
    // 77 de 90 dias do 1º trimestre: o plano previa 6,84 livros.
    expect(projectBooks(6.6, plan, '2027', '2027-03-18')).toBeCloseTo(28.9, 1);
    expect(projectBooks(8, plan, '2027', '2027-03-31')).toBeCloseTo(30, 5);
    expect(projectBooks(30, plan, '2027', '2027-12-31')).toBeCloseTo(30, 5);
  });
  it('sem plano usa os dias do ano', () => {
    expect(projectBooks(6, [0, 0, 0, 0], '2027', '2027-07-02')).toBeCloseTo(11.97, 1);
  });
  it('não projeta cedo demais, fora do ano ou antes de o plano começar', () => {
    expect(projectBooks(2, plan, '2027', '2027-01-20')).toBeNull();
    expect(projectBooks(2, plan, '2026', '2027-03-18')).toBeNull();
    expect(projectBooks(2, [0, 0, 7, 8], '2027', '2027-03-18')).toBeNull();
  });
});
