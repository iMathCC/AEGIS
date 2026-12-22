import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, first, resetDatabase } from '../db/helpers';

interface Envelope<T> {
  data: T;
}
interface Budgets {
  algorithm: string;
  month: string;
  elapsedFraction: number;
  budgets: Array<{
    categoryId: string;
    limitCents: number;
    effectiveFrom: string;
    version: number;
    spentCents: number;
    remainingCents: number;
    level: string;
    projectedCents: number | null;
  }>;
}

/** Mês futuro: sempre editável e com fração decorrida 0, independente do relógio do teste. */
function futureMonth(offset = 2): string {
  const now = new Date();
  const index = now.getUTCFullYear() * 12 + now.getUTCMonth() + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

describe('Orçamento mensal por categoria', () => {
  let client: Client;
  let seq = 0;
  let expenseCategory: string;
  let incomeCategory: string;
  let accountId: string;

  async function post(path: string, json: object): Promise<{ id: string }> {
    seq += 1;
    const response = await client.request(path, {
      method: 'POST',
      json,
      headers: { 'Idempotency-Key': `fb-${seq}` },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data;
  }

  function put(category: string, json: object, version?: number, key?: string) {
    seq += 1;
    return client.request(`/finance-budgets/${category}`, {
      method: 'PUT',
      json,
      headers: {
        'Idempotency-Key': key ?? `fb-put-${seq}`,
        ...(version === undefined ? {} : { 'If-Match': String(version) }),
      },
    });
  }

  async function read(month: string): Promise<Budgets> {
    const response = await client.request(`/finance-budgets?month=${month}`);
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<Budgets>>(response)).data;
  }

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
    expenseCategory = (await post('/life/finance/categories', { name: 'Mercado', kind: 'expense' }))
      .id;
    incomeCategory = (await post('/life/finance/categories', { name: 'Salário', kind: 'income' }))
      .id;
    accountId = (await post('/life/finance/accounts', { name: 'Conta' })).id;
  });

  it('exige sessão, query estrita e corpo fechado', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request(`/finance-budgets?month=${futureMonth()}`)).status).toBe(401);
    expect((await client.request('/finance-budgets')).status).toBe(400);
    expect((await client.request('/finance-budgets?month=2026-13')).status).toBe(400);
    expect((await client.request(`/finance-budgets?month=${futureMonth()}&x=1`)).status).toBe(400);
    const month = futureMonth();
    expect((await put(expenseCategory, { month, limitCents: 100, extra: 1 })).status).toBe(400);
    expect((await put(expenseCategory, { month, limitCents: -5 })).status).toBe(400);
    expect((await put(expenseCategory, { month, limitCents: 1.5 })).status).toBe(400);
  });

  it('cria, herda nos meses seguintes e calcula o gasto só de despesas ativas da categoria', async () => {
    const month = futureMonth(2);
    const next = futureMonth(3);
    expect((await put(expenseCategory, { month, limitCents: 50000 })).status).toBe(201);

    await post('/life/finance/transactions', {
      accountId,
      kind: 'expense',
      amountCents: 12000,
      date: `${month}-10`,
      description: 'Compra',
      categoryId: expenseCategory,
    });
    await post('/life/finance/transactions', {
      accountId,
      kind: 'income',
      amountCents: 99999,
      date: `${month}-11`,
      description: 'Receita não conta',
      categoryId: incomeCategory,
    });
    await post('/life/finance/transactions', {
      accountId,
      kind: 'expense',
      amountCents: 7777,
      date: `${month}-12`,
      description: 'Sem categoria não conta',
    });

    const current = await read(month);
    expect(current.algorithm).toBe('finance-budget-v1');
    expect(current.budgets).toHaveLength(1);
    expect(current.budgets[0]).toMatchObject({
      categoryId: expenseCategory,
      limitCents: 50000,
      effectiveFrom: month,
      spentCents: 12000,
      remainingCents: 38000,
      level: 'ok',
      projectedCents: null,
    });

    const inherited = await read(next);
    expect(inherited.budgets[0]).toMatchObject({
      limitCents: 50000,
      effectiveFrom: month,
      spentCents: 0,
    });
    expect((await read(futureMonth(1))).budgets).toHaveLength(0);
  });

  it('estouro vira "over" e lançamento arquivado deixa de contar', async () => {
    const month = futureMonth();
    await put(expenseCategory, { month, limitCents: 10000 });
    const tx = await post('/life/finance/transactions', {
      accountId,
      kind: 'expense',
      amountCents: 15000,
      date: `${month}-05`,
      description: 'Estourou',
      categoryId: expenseCategory,
    });
    expect((await read(month)).budgets[0]).toMatchObject({ level: 'over', remainingCents: -5000 });
    const archived = await client.request(`/life/finance/transactions/${tx.id}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': 'arch', 'If-Match': '1' },
    });
    expect(archived.status).toBe(200);
    expect((await read(month)).budgets[0]).toMatchObject({ level: 'ok', spentCents: 0 });
  });

  it('atualizar exige If-Match com a versão certa; replay idempotente não duplica efeito', async () => {
    const month = futureMonth();
    expect((await put(expenseCategory, { month, limitCents: 10000 })).status).toBe(201);
    expect((await put(expenseCategory, { month, limitCents: 20000 })).status).toBe(409);
    expect((await put(expenseCategory, { month, limitCents: 20000 }, 9)).status).toBe(409);
    const ok = await put(expenseCategory, { month, limitCents: 20000 }, 1, 'same-key');
    expect(ok.status).toBe(200);
    const replay = await put(expenseCategory, { month, limitCents: 20000 }, 1, 'same-key');
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    const row = await first<{ limit_cents: number; version: number }>(
      'SELECT limit_cents, version FROM finance_budgets WHERE category_id = ? AND effective_from = ?',
      expenseCategory,
      month,
    );
    expect(row).toEqual({ limit_cents: 20000, version: 2 });
    // Criar com If-Match também conflita: o orçamento do mês ainda não existe.
    const other = futureMonth(4);
    expect((await put(expenseCategory, { month: other, limitCents: 5 }, 1)).status).toBe(409);
  });

  it('limite 0 encerra o orçamento a partir do mês; histórico anterior permanece', async () => {
    const start = futureMonth(2);
    const end = futureMonth(4);
    await put(expenseCategory, { month: start, limitCents: 30000 });
    await put(expenseCategory, { month: end, limitCents: 0 });
    expect((await read(futureMonth(3))).budgets).toHaveLength(1);
    expect((await read(end)).budgets).toHaveLength(0);
    expect((await read(start)).budgets).toHaveLength(1);
  });

  it('recusa mês encerrado, categoria inexistente, de receita ou arquivada', async () => {
    expect((await put(expenseCategory, { month: '2020-01', limitCents: 100 })).status).toBe(400);
    expect((await put('inexistente', { month: futureMonth(), limitCents: 100 })).status).toBe(404);
    expect((await put(incomeCategory, { month: futureMonth(), limitCents: 100 })).status).toBe(400);
    await client.request(`/life/finance/categories/${expenseCategory}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': 'arch-cat', 'If-Match': '1' },
    });
    expect((await put(expenseCategory, { month: futureMonth(), limitCents: 100 })).status).toBe(
      404,
    );
  });

  it('audita criação e alteração sem conteúdo além dos valores do orçamento', async () => {
    const month = futureMonth();
    await put(expenseCategory, { month, limitCents: 10000 });
    await put(expenseCategory, { month, limitCents: 12000 }, 1);
    const rows = await all<{ action: string; before_json: string | null; after_json: string }>(
      "SELECT action, before_json, after_json FROM audit_log WHERE entity_type = 'finance_budget' ORDER BY created_at",
    );
    expect(rows.map((row) => row.action)).toEqual(['create', 'update']);
    expect(JSON.parse(rows[1]?.before_json ?? '{}')).toMatchObject({ limitCents: 10000 });
    expect(JSON.parse(rows[1]?.after_json ?? '{}')).toMatchObject({ limitCents: 12000 });
  });
});
