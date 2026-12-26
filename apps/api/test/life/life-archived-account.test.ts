import { beforeEach, describe, expect, it } from 'vitest';
import { all } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

type Row = Record<string, unknown> & { id: string; version: number };

const entry = (accountId: string) => ({
  accountId,
  kind: 'expense',
  amountCents: 100,
  date: '2026-12-01',
  description: 'Lançamento sintético',
});

describe('lançamentos e contas arquivadas ou corrigidas', () => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  async function account(name: string): Promise<Row> {
    const result = await send<Row>('POST', '/life/finance/accounts', { json: { name } });
    expect(result.status).toBe(201);
    return result.data;
  }

  const archive = (row: Row) =>
    send('DELETE', `/life/finance/accounts/${row.id}`, { version: row.version });

  /** Contas fora de uso com algum lançamento ou bem ativo: precisa ser sempre zero. */
  async function orphans(): Promise<number> {
    const [row] = await all<{ total: number }>(
      `SELECT count(*) AS total FROM finance_accounts a WHERE a.status <> 'active' AND (
         EXISTS (SELECT 1 FROM finance_transactions t WHERE t.account_id = a.id AND t.status = 'active')
         OR EXISTS (SELECT 1 FROM finance_balance_items b WHERE b.account_id = a.id AND b.status = 'active'))`,
    );
    return row?.total ?? -1;
  }

  it('recusa criar lançamento ou bem em conta arquivada e em versão antiga da conta', async () => {
    const archived = await account('Arquivada');
    expect((await archive(archived)).status).toBe(200);
    const old = await account('Antiga');
    const corrected = await send<Row>('PATCH', `/life/finance/accounts/${old.id}`, {
      json: { name: 'Nova' },
      version: 1,
    });
    expect(corrected.status).toBe(201);

    for (const id of [archived.id, old.id]) {
      const transaction = await send('POST', '/life/finance/transactions', { json: entry(id) });
      const item = await send('POST', '/life/finance/balance', {
        json: { kind: 'asset', name: 'Bem', amountCents: 1, date: '2026-12-01', accountId: id },
      });
      expect([transaction.status, item.status]).toEqual([409, 409]);
      expect(transaction.message).toMatch(/arquivada ou alterada/);
    }
    expect(
      (await send('POST', '/life/finance/transactions', { json: entry(corrected.data.id) })).status,
    ).toBe(201);
    expect(await orphans()).toBe(0);
  });

  it('recusa mover para conta arquivada, mas deixa corrigir lançamento antigo', async () => {
    const origin = await account('Origem');
    const archived = await account('Destino');
    await archive(archived);
    const created = await send<Row>('POST', '/life/finance/transactions', {
      json: entry(origin.id),
    });
    const moved = await send('PATCH', `/life/finance/transactions/${created.data.id}`, {
      json: { accountId: archived.id },
      version: 1,
    });
    expect(moved.status).toBe(409);

    // Estado legado: a conta foi arquivada com o lançamento ainda ativo.
    await all(`UPDATE finance_accounts SET status = 'archived' WHERE id = '${origin.id}'`);
    const fixed = await send<Row>('PATCH', `/life/finance/transactions/${created.data.id}`, {
      json: { amountCents: 250, accountId: origin.id },
      version: 1,
    });
    expect(fixed.status).toBe(201);
    expect(fixed.data).toMatchObject({ amountCents: 250, accountId: origin.id });
  });

  it('a importação acusa a linha com conta inexistente ou arquivada', async () => {
    const active = await account('Ativa');
    const archived = await account('Arquivada');
    await archive(archived);
    const content = [
      'conta,tipo,valor_centavos,data,descricao',
      `${active.id},expense,1200,2026-12-01,ok`,
      `${archived.id},expense,1200,2026-12-01,arquivada`,
      'inexistente,expense,1200,2026-12-01,sem conta',
    ].join('\n');
    const file = { domain: 'finance_transactions', format: 'csv', content };
    const preview = await send<{ rows: { status: string }[] }>('POST', '/life/imports/preview', {
      json: file,
    });
    expect(preview.data.rows.map((row) => row.status)).toEqual(['valid', 'invalid', 'invalid']);
    const commit = await send<{ imported: number }>('POST', '/life/imports', {
      json: { ...file, confirm: true },
    });
    expect([commit.status, commit.data.imported]).toEqual([201, 1]);
    expect(await orphans()).toBe(0);
  });

  it('arquivar e lançar ao mesmo tempo nunca deixa lançamento em conta arquivada', async () => {
    let outcomes = 0;
    for (let round = 0; round < 12; round += 1) {
      const row = await account(`Disputa ${round}`);
      const [archived, created] = await Promise.all([
        archive(row),
        send('POST', '/life/finance/transactions', { json: entry(row.id) }),
      ]);
      expect([archived.status, created.status].sort()).toEqual(
        archived.status === 200 ? [200, 409] : [201, 409],
      );
      outcomes += 1;
    }
    expect(outcomes).toBe(12);
    expect(await orphans()).toBe(0);
  });
});

describe('patrimônio pela avaliação mais recente', () => {
  it('conta cada bem uma vez, até a data final do período', async () => {
    const { send } = await freshApi();
    const value = async (json: Record<string, unknown>) => {
      const result = await send('POST', '/life/finance/balance', {
        json: { kind: 'asset', ...json },
      });
      expect(result.status).toBe(201);
    };
    await value({ name: 'Carro', amountCents: 5_000_000, date: '2026-01-10' });
    await value({ name: ' carro ', amountCents: 4_800_000, date: '2026-02-10' });
    await value({ name: 'Bicicleta', amountCents: 100_000, date: '2026-02-01' });
    await value({ kind: 'debt', name: 'Carro', amountCents: 1_000_000, date: '2026-02-01' });

    const patrimony = async (from: string, to: string) =>
      (
        await send<{ patrimonyCents: number | null; algorithmVersion: string }>(
          'GET',
          `/life/finance/summary?from=${from}&to=${to}`,
        )
      ).data;
    expect(await patrimony('2026-01-01', '2026-12-31')).toMatchObject({
      patrimonyCents: 3_900_000,
      algorithmVersion: 'finance-summary-v2',
    });
    expect((await patrimony('2026-01-01', '2026-01-31')).patrimonyCents).toBe(5_000_000);
    // A última avaliação continua valendo em um período sem avaliação nova.
    expect((await patrimony('2026-06-01', '2026-06-30')).patrimonyCents).toBe(3_900_000);
    expect((await patrimony('2025-01-01', '2025-12-31')).patrimonyCents).toBeNull();
  });
});

describe('coluna amount na importação', () => {
  it.each([
    ['csv', 'conta,tipo,amount,data,descricao\nx,expense,12,2026-12-01,café'],
    ['json', '[{"accountId":"x","kind":"expense","amount":12,"date":"2026-12-01"}]'],
  ])('%s: é recusada com a orientação do nome certo', async (format, content) => {
    const { send } = await freshApi();
    for (const domain of ['finance_transactions', 'finance_balance_items']) {
      const result = await send('POST', '/life/imports/preview', {
        json: { domain, format, content },
      });
      expect([domain, result.status]).toEqual([domain, 400]);
      expect(result.message).toMatch(/amount_cents.*valor_centavos/);
    }
  });
});
