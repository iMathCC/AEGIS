import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  accountBalances,
  currentMonth,
  expenseBreakdown,
  monthLabel,
  monthRange,
  parseMoneyToCents,
  parseSignedMoneyToCents,
  savingsRate,
  shiftMonth,
} from '../src/features/finance/money';

describe('parseMoneyToCents', () => {
  it.each([
    ['25,90', 2590],
    ['25', 2500],
    ['0,5', 50],
    ['1.234,56', 123456],
    ['R$ 8,00', 800],
    ['12.5', 1250],
    ['12.50', 1250],
    ['1.234', 123400],
    ['1.234.567', 123456700],
    ['0', 0],
  ])('interpreta %s como %i centavos', (text, cents) => {
    expect(parseMoneyToCents(text)).toBe(cents);
  });

  it.each([
    '',
    '  ',
    'abc',
    '-5',
    '1,234',
    '12,345',
    '1.23.4',
    '1..2',
    '1,2,3',
    '12.345,6.7',
    '1e5',
  ])('recusa %j sem adivinhar', (text) => {
    expect(parseMoneyToCents(text)).toBeNull();
  });

  it('recusa valores acima do teto defensivo', () => {
    expect(parseMoneyToCents('999.999.999.999,99')).toBeNull();
    expect(parseMoneyToCents('99.999.999.999,99')).not.toBeNull();
  });

  it('não sofre erro de ponto flutuante (19,99 → 1999)', () => {
    expect(parseMoneyToCents('19,99')).toBe(1999);
    expect(parseMoneyToCents('0,29')).toBe(29);
  });
});

describe('meses', () => {
  it('desloca meses atravessando o ano', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-03', 0)).toBe('2026-03');
  });
  it('calcula o intervalo inclusive, com ano bissexto', () => {
    expect(monthRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('rotula em português e usa a data local', () => {
    expect(monthLabel('2026-12')).toBe('dezembro de 2026');
    expect(currentMonth(new Date(2026, 11, 31, 23, 59))).toBe('2026-12');
  });
});

describe('análises determinísticas', () => {
  it('taxa de poupança é nula sem receita', () => {
    expect(savingsRate(0, 500)).toBeNull();
    expect(savingsRate(10000, 7500)).toBeCloseTo(0.25);
    expect(savingsRate(10000, 12000)).toBeCloseTo(-0.2);
  });

  it('ordena despesas por valor, ignora categorias de receita e nomeia desconhecidas', () => {
    const rows = expenseBreakdown(
      {
        expenseCents: 1000,
        byCategory: [
          { categoryId: 'a', amountCents: 200 },
          { categoryId: 'b', amountCents: 600 },
          { categoryId: 'inc', amountCents: 999 },
          { categoryId: 'gone', amountCents: 200 },
        ],
      },
      [
        { id: 'a', name: 'Lazer', kind: 'expense' },
        { id: 'b', name: 'Mercado', kind: 'expense' },
        { id: 'inc', name: 'Salário', kind: 'income' },
      ],
    );
    expect(rows.map((row) => row.name)).toEqual(['Mercado', 'Lazer', 'Sem categoria']);
    expect(rows[0]?.share).toBeCloseTo(0.6);
    expect(rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1);
  });

  it('lista vazia não divide por zero', () => {
    expect(expenseBreakdown({ expenseCents: 0, byCategory: [] }, [])).toEqual([]);
  });

  it('saldo estimado considera inicial, receitas e despesas e sinaliza transferências', () => {
    const [main, other] = accountBalances(
      [
        { id: 'c1', name: 'Corrente', initialBalanceCents: 10000 },
        { id: 'c2', name: 'Carteira', initialBalanceCents: 0 },
      ],
      [
        { accountId: 'c1', kind: 'income', amountCents: 5000 },
        { accountId: 'c1', kind: 'expense', amountCents: 2500 },
        { accountId: 'c1', kind: 'transfer', amountCents: 9999 },
        { accountId: 'c2', kind: 'expense', amountCents: 300 },
      ],
    );
    expect(main).toMatchObject({ balanceCents: 12500, transfersIgnored: 1 });
    expect(other).toMatchObject({ balanceCents: -300, transfersIgnored: 0 });
  });

  it('categorias padrão têm slugs únicos e cobrem receita e despesa', () => {
    const slugs = DEFAULT_CATEGORIES.map((category) => category.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(DEFAULT_CATEGORIES.some((category) => category.kind === 'income')).toBe(true);
    expect(DEFAULT_CATEGORIES.some((category) => category.kind === 'expense')).toBe(true);
  });
});

describe('saldo negativo', () => {
  it.each([
    ['-150,00', -15_000],
    ['- R$ 1.250,50', -125_050],
    ['R$ -8', -800],
    ['\u2212150', -15_000],
    ['0', 0],
    ['-0', 0],
    ['12,50', 1_250],
  ])('aceita %s no saldo', (text, cents) => {
    expect(parseSignedMoneyToCents(text)).toBe(cents);
  });
  it.each(['--1', '1-', '-', '-1.5.0', ''])('recusa %s', (text) => {
    expect(parseSignedMoneyToCents(text)).toBeNull();
  });
  it('valores de lançamento seguem sem sinal', () => {
    expect(parseMoneyToCents('-150,00')).toBeNull();
  });
});
