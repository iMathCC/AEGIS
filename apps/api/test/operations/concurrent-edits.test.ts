import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { app } from '../../src/app';
import { bodyOf, ORIGIN, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, resetDatabase, testDb } from '../db/helpers';

/**
 * Duas edições partem da mesma versão. A vencedora é gravada exatamente entre a leitura e o lote
 * da perdedora, o que torna a corrida determinística. A perdedora precisa receber 409 e não pode
 * mudar nada: um 200 diria ao usuário que a edição foi salva.
 */

/** O lote de uma mutação idempotente tem ao menos seis instruções; os demais são menores. */
const MIN_MUTATION_BATCH = 6;
const CAREER_AREA = '01a1fb52-074d-7043-a390-7ce33d475268';
const TIMEZONE = 'America/Sao_Paulo';

/** Mudam a cada requisição, sem relação com a edição. */
const VOLATILE_TABLES = ['rate_limits', 'sessions', 'd1_migrations', '_cf_METADATA'];

type Method = 'POST' | 'PATCH' | 'PUT' | 'DELETE';
interface Edit {
  method: Method;
  path: string;
  json?: unknown;
  version?: number;
}

async function databaseState(): Promise<Record<string, unknown[]>> {
  const tables = await all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const state: Record<string, unknown[]> = {};
  for (const { name } of tables) {
    if (!VOLATILE_TABLES.includes(name)) state[name] = await all(`SELECT * FROM "${name}"`);
  }
  return state;
}

function envWithHook(beforeMutation: () => Promise<void>) {
  const database = testDb();
  let pending = true;
  const hooked = new Proxy(database, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (property === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          if (pending && statements.length >= MIN_MUTATION_BATCH) {
            pending = false;
            await beforeMutation();
          }
          return target.batch(statements);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { ...env, DB: hooked };
}

describe('edições simultâneas fora de Planning', () => {
  let client: Client;
  let sequence = 0;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  function send(edit: Edit): Promise<Response> {
    sequence += 1;
    return client.request(edit.path, {
      method: edit.method,
      json: edit.json ?? {},
      headers: {
        'Idempotency-Key': `corrida-${sequence}`,
        ...(edit.version === undefined ? {} : { 'If-Match': String(edit.version) }),
      },
    });
  }

  async function create<T = { id: string; version: number }>(
    path: string,
    json: unknown,
    method: Method = 'POST',
  ): Promise<T> {
    const response = await send({ method, path, json });
    expect(response.status, await response.clone().text()).toBeLessThan(300);
    return (await bodyOf<{ data: T }>(response)).data;
  }

  async function expectLoserRejected(winner: Edit, loser: Edit): Promise<void> {
    let afterWinner: Record<string, unknown[]> | undefined;
    const response = await app.request(
      `${ORIGIN}/api/v1${loser.path}`,
      {
        method: loser.method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'CF-Connecting-IP': '203.0.113.10',
          'User-Agent': 'Mozilla/5.0',
          Cookie: Object.entries(client.cookies)
            .map(([name, value]) => `${name}=${value}`)
            .join('; '),
          'X-CSRF-Token': client.csrf,
          'Idempotency-Key': 'perdedora',
          ...(loser.version === undefined ? {} : { 'If-Match': String(loser.version) }),
        },
        body: JSON.stringify(loser.json ?? {}),
      },
      envWithHook(async () => {
        const won = await send(winner);
        expect(won.status, await won.clone().text()).toBeLessThan(300);
        afterWinner = await databaseState();
      }),
    );
    const text = await response.text();
    expect(afterWinner, `a corrida não aconteceu: ${response.status} ${text}`).toBeDefined();
    expect.soft(response.status, text).toBe(409);
    expect(await databaseState()).toEqual(afterWinner);
  }

  describe('metas', () => {
    let goal: { id: string; version: number };
    const edit = (path: string, json?: unknown, method: Method = 'POST'): Edit => ({
      method,
      path: `/goals/${goal.id}${path}`,
      json,
      version: goal.version,
    });

    beforeEach(async () => {
      goal = await create('/goals', { title: 'Meta', areaId: CAREER_AREA });
    });

    it.each([
      ['edição', () => edit('', { title: 'Perdedora' }, 'PATCH')],
      ['conclusão', () => edit('/complete')],
      ['arquivamento', () => edit('/archive')],
      ['progresso', () => edit('/progress', { manualProgress: 40 })],
    ])('%s', async (_name, loser) => {
      await expectLoserRejected(edit('', { title: 'Vencedora' }, 'PATCH'), loser());
    });

    it('marco', async () => {
      const milestone = await create(`/goals/${goal.id}/milestones`, { title: 'Marco' });
      const change = (title: string): Edit => ({
        method: 'PATCH',
        path: `/goals/${goal.id}/milestones/${milestone.id}`,
        json: { title },
        version: milestone.version,
      });
      await expectLoserRejected(change('Vencedora'), change('Perdedora'));
    });
  });

  describe('projetos', () => {
    let project: { id: string; version: number };
    const edit = (path: string, json: object, method: Method): Edit => ({
      method,
      path: `/projects/${project.id}${path}`,
      json: { ...json, version: project.version },
      version: project.version,
    });

    beforeEach(async () => {
      project = await create('/projects', { title: 'Projeto' });
    });

    it('edição', async () => {
      await expectLoserRejected(
        edit('', { title: 'Vencedora' }, 'PATCH'),
        edit('', { title: 'Perdedora' }, 'PATCH'),
      );
    });

    it('exclusão', async () => {
      await expectLoserRejected(edit('', { title: 'Vencedora' }, 'PATCH'), {
        method: 'DELETE',
        path: `/projects/${project.id}`,
        version: project.version,
      });
    });

    it('metas ligadas', async () => {
      const goal = await create('/goals', { title: 'Meta', areaId: CAREER_AREA });
      await expectLoserRejected(
        edit('', { title: 'Vencedora' }, 'PATCH'),
        edit('/goals', { goalIds: [goal.id] }, 'PUT'),
      );
    });

    it('marco novo e marco editado', async () => {
      await expectLoserRejected(
        edit('', { title: 'Vencedora' }, 'PATCH'),
        edit('/milestones', { title: 'Perdedora' }, 'POST'),
      );
      project = { ...project, version: project.version + 1 };
      const milestone = await (async () => {
        const response = await send(edit('/milestones', { title: 'Marco' }, 'POST'));
        expect(response.status, await response.clone().text()).toBe(201);
        return (await bodyOf<{ data: { id: string; version: number } }>(response)).data;
      })();
      const change = (title: string): Edit => ({
        method: 'PATCH',
        path: `/projects/${project.id}/milestones/${milestone.id}`,
        json: { title, version: milestone.version },
        version: milestone.version,
      });
      await expectLoserRejected(change('Vencedora'), change('Perdedora'));
    });
  });

  describe('tarefas', () => {
    let task: { id: string; version: number };
    const edit = (path: string, json: object, method: Method): Edit => ({
      method,
      path: `/tasks/${task.id}${path}`,
      json: { ...json, version: task.version },
      version: task.version,
    });

    beforeEach(async () => {
      task = await create('/tasks', { title: 'Tarefa' });
    });

    it.each([
      ['edição', () => edit('', { title: 'Perdedora' }, 'PATCH')],
      ['conclusão', () => edit('/complete', {}, 'POST')],
      [
        'exclusão',
        (): Edit => ({ method: 'DELETE', path: `/tasks/${task.id}`, version: task.version }),
      ],
    ])('%s', async (_name, loser) => {
      await expectLoserRejected(edit('', { title: 'Vencedora' }, 'PATCH'), loser());
    });

    it('dependências', async () => {
      const other = await create('/tasks', { title: 'Outra' });
      await expectLoserRejected(
        edit('', { title: 'Vencedora' }, 'PATCH'),
        edit('/dependencies', { dependencyIds: [other.id] }, 'PUT'),
      );
    });
  });

  it('plano semanal: a perdedora não troca as tarefas da vencedora', async () => {
    const first = await create('/tasks', { title: 'Primeira' });
    const second = await create('/tasks', { title: 'Segunda' });
    const week = await client.request('/weekly-plan');
    const { weekStart } = (await bodyOf<{ data: { weekStart: string } }>(week)).data;
    await create('/weekly-plan', { weekStart, taskIds: [first.id, second.id] }, 'PUT');
    const change = (taskIds: string[]): Edit => ({
      method: 'PUT',
      path: '/weekly-plan',
      json: { weekStart, taskIds },
      version: 1,
    });
    await expectLoserRejected(change([first.id]), change([second.id]));
  });

  it('orçamento', async () => {
    const category = await create('/life/finance/categories', { name: 'Mercado', kind: 'expense' });
    const path = `/finance-budgets/${category.id}`;
    const month = '2099-01';
    await create(path, { month, limitCents: 100 }, 'PUT');
    const change = (limitCents: number): Edit => ({
      method: 'PUT',
      path,
      json: { month, limitCents },
      version: 1,
    });
    await expectLoserRejected(change(200), change(300));
  });

  it('revisão semanal', async () => {
    const response = await client.request('/intelligence/reviews');
    const { weekStart } = (await bodyOf<{ data: { weekStart: string } }>(response)).data;
    const review = await create('/intelligence/reviews', {
      weekStart,
      timezone: TIMEZONE,
      reflections: { worked: 'Inicial' },
    });
    const change = (worked: string): Edit => ({
      method: 'PATCH',
      path: `/intelligence/reviews/saved/${review.id}`,
      json: { reflections: { worked }, version: 1 },
      version: 1,
    });
    await expectLoserRejected(change('Vencedora'), change('Perdedora'));
  });

  it('estado de alerta', async () => {
    const change = (action: string): Edit => ({
      method: 'POST',
      path: `/intelligence/alerts/alertasintetico/${action}`,
      json: { version: 1 },
      version: 1,
    });
    expect((await send(change('acknowledge'))).status).toBe(200);
    await expectLoserRejected(change('acknowledge'), change('dismiss'));
  });

  it('decisão de adaptação', async () => {
    const past = new Date(Date.now() - 10 * 86_400_000).toISOString();
    for (let index = 0; index < 3; index += 1) {
      await create('/tasks', {
        title: `Atrasada ${index}`,
        priority: 'high',
        dueDate: past.slice(0, 10),
      });
    }
    const response = await client.request('/adaptation/proposals');
    const proposalId = (await bodyOf<{ data: Array<{ id: string }> }>(response)).data[0]?.id;
    expect(proposalId).toBeDefined();
    const change = (action: string): Edit => ({
      method: 'POST',
      path: '/adaptation/decisions',
      json: { proposalId, action, version: 1 },
    });
    expect((await send(change('accept'))).status).toBe(201);
    await expectLoserRejected(change('defer'), change('reject'));
  });

  describe('estudos', () => {
    const newSession = () =>
      create<{ session: { id: string; version: number }; observation: { id: string } }>(
        '/studies/sessions',
        {
          topic: 'Estudo',
          startedAt: new Date(Date.now() - 3_600_000).toISOString(),
          timezone: TIMEZONE,
          durationMinutes: 30,
        },
      );

    it('exclusão de sessão', async () => {
      await newSession();
      const [session] = await all<{ id: string }>('SELECT id FROM study_sessions');
      const remove: Edit = {
        method: 'DELETE',
        path: `/studies/sessions/${session!.id}`,
        version: 1,
      };
      await expectLoserRejected(remove, remove);
    });

    it('correção de observação', async () => {
      await newSession();
      const [observation] = await all<{ id: string }>('SELECT id FROM metric_observations');
      const change = (valueNum: number): Edit => ({
        method: 'POST',
        path: `/studies/observations/${observation!.id}/supersede`,
        json: { valueNum, reason: 'Teste' },
      });
      await expectLoserRejected(change(40), change(50));
    });
  });

  describe('registros de vida', () => {
    let account: { id: string; version: number };
    const correct = (name: string): Edit => ({
      method: 'PATCH',
      path: `/life/finance/accounts/${account.id}`,
      json: { name },
      version: account.version,
    });
    const archive = (): Edit => ({
      method: 'DELETE',
      path: `/life/finance/accounts/${account.id}`,
      version: account.version,
    });

    beforeEach(async () => {
      account = await create('/life/finance/accounts', { name: 'Conta' });
    });

    it('duas correções não deixam dois registros ativos', async () => {
      await expectLoserRejected(correct('Vencedora'), correct('Perdedora'));
      expect(await all("SELECT name FROM finance_accounts WHERE status = 'active'")).toEqual([
        { name: 'Vencedora' },
      ]);
    });

    it('correção depois de arquivamento não ressuscita o registro', async () => {
      await expectLoserRejected(archive(), correct('Perdedora'));
    });

    it('arquivamento depois de correção', async () => {
      await expectLoserRejected(correct('Vencedora'), archive());
    });
  });
});
