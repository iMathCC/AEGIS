import type {
  FinanceAccountDto,
  FinanceCategoryDto,
  FinanceSummaryDto,
  FinanceTransactionDto,
} from '@personal-os/shared';

/** Teto defensivo: 100 bilhões de reais em centavos, bem abaixo de Number.MAX_SAFE_INTEGER. */
export const MAX_CENTS = 10_000_000_000_000;

/**
 * Converte o que a pessoa digita ("12,50", "1.234,56", "R$ 8", "12.5") em centavos inteiros.
 * Retorna `null` quando o texto é ambíguo ou inválido: nunca adivinha um valor monetário.
 */
export function parseMoneyToCents(input: string): number | null {
  const text = input.replace(/R\$/gi, '').replace(/\s+/g, '');
  if (text === '') return null;
  let normalized: string;
  if (text.includes(',')) {
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/.test(text)) return null;
    normalized = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+$/.test(text)) {
    normalized = text;
  } else if (/^\d+\.\d{1,2}$/.test(text)) {
    normalized = text;
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    normalized = text.replace(/\./g, '');
  } else {
    return null;
  }
  const [whole = '0', fraction = ''] = normalized.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null;
  return cents;
}

/** Saldo pode ser negativo (cheque especial): aceita um sinal antes do valor ou do "R$". */
export function parseSignedMoneyToCents(input: string): number | null {
  const text = input.replace(/R\$/i, '').replace(/\s+/g, '');
  if (!/^[-\u2212]/.test(text)) return parseMoneyToCents(text);
  const cents = parseMoneyToCents(text.slice(1));
  return cents === null || cents === 0 ? cents : -cents;
}

export function localDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Mês no formato AAAA-MM. */
export function currentMonth(now: Date = new Date()): string {
  return localDateString(now).slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (mon - 1) + delta;
  const nextYear = Math.floor(index / 12);
  return `${nextYear}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function monthRange(month: string): { from: string; to: string } {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}

export function monthLabel(month: string): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const name = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, mon - 1, 1)),
  );
  return `${name} de ${year}`;
}

/** Taxa de poupança em 0–1; `null` sem receita (evita divisão por zero e falsa precisão). */
export function savingsRate(incomeCents: number, expenseCents: number): number | null {
  if (incomeCents <= 0) return null;
  return (incomeCents - expenseCents) / incomeCents;
}

export interface CategoryShare {
  readonly categoryId: string | null;
  readonly name: string;
  readonly amountCents: number;
  /** Fração do total de despesas (0–1). */
  readonly share: number;
}

export function expenseBreakdown(
  summary: Pick<FinanceSummaryDto, 'byCategory' | 'expenseCents'>,
  categories: readonly Pick<FinanceCategoryDto, 'id' | 'name' | 'kind'>[],
): CategoryShare[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const rows = summary.byCategory
    .map((row) => ({ row, category: byId.get(row.categoryId) }))
    .filter(({ category }) => category === undefined || category.kind === 'expense')
    .map(({ row, category }) => ({
      categoryId: row.categoryId,
      name: category?.name ?? 'Sem categoria',
      amountCents: row.amountCents,
    }));
  const total = rows.reduce((sum, row) => sum + row.amountCents, 0);
  return rows
    .sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name, 'pt-BR'))
    .map((row) => ({ ...row, share: total === 0 ? 0 : row.amountCents / total }));
}

export interface AccountBalance {
  readonly accountId: string;
  readonly name: string;
  readonly balanceCents: number;
  /** Transferências não alteram este saldo estimado; sinaliza a limitação. */
  readonly transfersIgnored: number;
}

/**
 * Saldo estimado = saldo inicial + receitas − despesas lançadas. Transferências ficam fora
 * porque o registro não guarda o sentido do movimento; a contagem é exposta ao usuário.
 */
export function accountBalances(
  accounts: readonly Pick<FinanceAccountDto, 'id' | 'name' | 'initialBalanceCents'>[],
  transactions: readonly Pick<FinanceTransactionDto, 'accountId' | 'kind' | 'amountCents'>[],
): AccountBalance[] {
  return accounts.map((account) => {
    let balance = account.initialBalanceCents;
    let transfers = 0;
    for (const tx of transactions) {
      if (tx.accountId !== account.id) continue;
      if (tx.kind === 'income') balance += tx.amountCents;
      else if (tx.kind === 'expense') balance -= tx.amountCents;
      else transfers += 1;
    }
    return {
      accountId: account.id,
      name: account.name,
      balanceCents: balance,
      transfersIgnored: transfers,
    };
  });
}

export interface DefaultCategory {
  readonly slug: string;
  readonly name: string;
  readonly kind: 'income' | 'expense';
}

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { slug: 'moradia', name: 'Moradia', kind: 'expense' },
  { slug: 'mercado', name: 'Mercado', kind: 'expense' },
  { slug: 'alimentacao-fora', name: 'Alimentação fora', kind: 'expense' },
  { slug: 'transporte', name: 'Transporte', kind: 'expense' },
  { slug: 'saude', name: 'Saúde', kind: 'expense' },
  { slug: 'educacao', name: 'Educação', kind: 'expense' },
  { slug: 'lazer', name: 'Lazer', kind: 'expense' },
  { slug: 'assinaturas', name: 'Assinaturas', kind: 'expense' },
  { slug: 'outras-despesas', name: 'Outras despesas', kind: 'expense' },
  { slug: 'salario', name: 'Salário', kind: 'income' },
  { slug: 'outras-receitas', name: 'Outras receitas', kind: 'income' },
];
