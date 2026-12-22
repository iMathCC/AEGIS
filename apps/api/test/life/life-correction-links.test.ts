import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, first, resetDatabase } from '../db/helpers';

interface Envelope<T> {
  data: T;
}
interface Rec {
  id: string;
  version: number;
}

describe('Corrigir um registro pai mantém os filhos ligados à nova versão', () => {
  let client: Client;
  let seq = 0;

  async function create(path: string, json: object): Promise<Rec> {
    seq += 1;
    const response = await client.request(path, {
      method: 'POST',
      json,
      headers: { 'Idempotency-Key': `lc-${seq}` },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<Rec>>(response)).data;
  }

  async function correct(path: string, record: Rec, json: object): Promise<Rec> {
    seq += 1;
    const response = await client.request(`${path}/${record.id}`, {
      method: 'PATCH',
      json,
      headers: { 'Idempotency-Key': `lc-${seq}`, 'If-Match': String(record.version) },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<Rec>>(response)).data;
  }

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  it('livro: sessões e notas ativas seguem; versão antiga de sessão fica com o pai antigo', async () => {
    const book = await create('/life/reading/materials', { title: 'Livro', totalPages: 100 });
    const keep = await create('/life/reading/sessions', {
      materialId: book.id,
      date: '2026-11-02',
      pagesRead: 10,
    });
    const edited = await create('/life/reading/sessions', {
      materialId: book.id,
      date: '2026-11-03',
      pagesRead: 5,
    });
    await create('/life/reading/notes', {
      materialId: book.id,
      date: '2026-11-03',
      kind: 'note',
      content: 'ideia',
    });
    const newEdited = await correct('/life/reading/sessions', edited, { pagesRead: 8 });

    const corrected = await correct('/life/reading/materials', book, { status: 'finished' });

    const active = await all<{ id: string; material_id: string }>(
      "SELECT id, material_id FROM reading_sessions WHERE status = 'active' ORDER BY date",
    );
    expect(active.map((row) => row.id)).toEqual([keep.id, newEdited.id]);
    expect(active.every((row) => row.material_id === corrected.id)).toBe(true);
    const notes = await all<{ material_id: string }>(
      "SELECT material_id FROM reading_notes WHERE status = 'active'",
    );
    expect(notes).toEqual([{ material_id: corrected.id }]);
    // A versão substituída da sessão continua ligada ao livro antigo (histórico preservado).
    const old = await first<{ material_id: string }>(
      'SELECT material_id FROM reading_sessions WHERE id = ?',
      edited.id,
    );
    expect(old.material_id).toBe(book.id);

    const summary = await bodyOf<Envelope<{ pagesRead: number }>>(
      await client.request('/life/reading/summary?from=2026-11-01&to=2026-11-30'),
    );
    expect(summary.data.pagesRead).toBe(18);
  });

  it('categoria: lançamentos ativos e orçamento seguem a nova versão', async () => {
    const category = await create('/life/finance/categories', { name: 'Mercado', kind: 'expense' });
    const account = await create('/life/finance/accounts', { name: 'Conta' });
    await create('/life/finance/transactions', {
      accountId: account.id,
      categoryId: category.id,
      kind: 'expense',
      amountCents: 5000,
      date: '2099-06-10',
      description: 'Compra',
    });
    seq += 1;
    await client.request(`/finance-budgets/${category.id}`, {
      method: 'PUT',
      json: { month: '2099-06', limitCents: 20000 },
      headers: { 'Idempotency-Key': `lc-${seq}` },
    });

    const renamed = await correct('/life/finance/categories', category, { name: 'Supermercado' });

    const tx = await first<{ category_id: string }>(
      "SELECT category_id FROM finance_transactions WHERE status = 'active'",
    );
    expect(tx.category_id).toBe(renamed.id);
    const budget = await first<{ category_id: string }>('SELECT category_id FROM finance_budgets');
    expect(budget.category_id).toBe(renamed.id);

    const budgets = await bodyOf<
      Envelope<{ budgets: Array<{ categoryId: string; spentCents: number; limitCents: number }> }>
    >(await client.request('/finance-budgets?month=2099-06'));
    expect(budgets.data.budgets).toEqual([
      expect.objectContaining({ categoryId: renamed.id, spentCents: 5000, limitCents: 20000 }),
    ]);
  });

  it('conta e métrica de saúde: filhos ativos acompanham a correção', async () => {
    const account = await create('/life/finance/accounts', { name: 'Conta' });
    await create('/life/finance/transactions', {
      accountId: account.id,
      kind: 'income',
      amountCents: 100,
      date: '2026-11-05',
      description: 'Entrada',
    });
    const renamedAccount = await correct('/life/finance/accounts', account, { name: 'Conta nova' });
    const tx = await first<{ account_id: string }>(
      "SELECT account_id FROM finance_transactions WHERE status = 'active'",
    );
    expect(tx.account_id).toBe(renamedAccount.id);

    const metric = await create('/life/health/metrics', {
      key: 'sono',
      label: 'Sono',
      unit: 'min',
    });
    await create('/life/health/observations', {
      metricId: metric.id,
      date: '2026-11-05',
      value: 450,
    });
    const renamedMetric = await correct('/life/health/metrics', metric, { label: 'Sono (min)' });
    const obs = await first<{ metric_id: string }>(
      "SELECT metric_id FROM health_observations WHERE status = 'active'",
    );
    expect(obs.metric_id).toBe(renamedMetric.id);
    const summary = await bodyOf<Envelope<{ metrics: Array<{ metricKey: string }> }>>(
      await client.request('/life/health/summary?from=2026-11-01&to=2026-11-30'),
    );
    expect(summary.data.metrics.map((m) => m.metricKey)).toEqual(['sono']);
  });

  it('transferência pareada: o par ativo passa a apontar para a nova versão', async () => {
    const account = await create('/life/finance/accounts', { name: 'Conta' });
    const first1 = await create('/life/finance/transactions', {
      accountId: account.id,
      kind: 'transfer',
      amountCents: 100,
      date: '2026-11-05',
      description: 'Saída',
    });
    const second = await create('/life/finance/transactions', {
      accountId: account.id,
      kind: 'transfer',
      amountCents: 100,
      date: '2026-11-05',
      description: 'Entrada',
      transferPairId: first1.id,
    });
    const fixed = await correct('/life/finance/transactions', first1, { amountCents: 120 });
    const pair = await first<{ transfer_pair_id: string }>(
      'SELECT transfer_pair_id FROM finance_transactions WHERE id = ?',
      second.id,
    );
    expect(pair.transfer_pair_id).toBe(fixed.id);
  });

  it('corrigir registro com identificador externo funciona e a versão antiga segue detectando duplicata', async () => {
    const metric = await create('/life/health/metrics', {
      key: 'peso',
      label: 'Peso',
      unit: 'g',
      externalId: 'default:health:peso',
    });
    const obs = await create('/life/health/observations', {
      metricId: metric.id,
      date: '2026-11-05',
      value: 72000,
      externalId: 'nb:h:2026-11-05:peso',
    });
    const fixed = await correct('/life/health/observations', obs, { value: 72500 });
    const row = await first<{ external_id: string | null; origin_kind: string }>(
      'SELECT external_id, origin_kind FROM health_observations WHERE id = ?',
      fixed.id,
    );
    expect(row).toEqual({ external_id: null, origin_kind: 'corrected' });
    // Reimportar o mesmo dia continua sendo recusado como duplicata pela versão antiga.
    seq += 1;
    const again = await client.request('/life/health/observations', {
      method: 'POST',
      json: {
        metricId: metric.id,
        date: '2026-11-05',
        value: 1,
        externalId: 'nb:h:2026-11-05:peso',
      },
      headers: { 'Idempotency-Key': `lc-${seq}` },
    });
    expect(again.status).toBe(409);
  });
});
