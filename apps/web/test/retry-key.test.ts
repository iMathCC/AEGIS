import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  financeBudgetsApi,
  observationsApi,
  personalRecordsApi,
  setCsrfToken,
  studiesApi,
  subscribeToUnauthorized,
  tasksApi,
} from '@/lib/api';

type Outcome = 'lost' | number;

let keys: string[];
let outcomes: Outcome[];

beforeEach(() => {
  keys = [];
  outcomes = [];
  setCsrfToken('csrf');
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) => {
    keys.push((init.headers as Record<string, string>)['Idempotency-Key'] ?? '');
    const outcome = outcomes.shift() ?? 201;
    if (outcome === 'lost') throw new TypeError('Failed to fetch');
    const body =
      outcome < 400 ? { data: {}, meta: {} } : { error: { code: 'X', message: 'falhou' } };
    return new Response(JSON.stringify(body), { status: outcome });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

const body = (title: string) =>
  ({ title, status: 'todo', priority: 'medium', dependencyIds: [] }) as const;

let clicks = 0;
/** Cada clique da tela gera uma chave nova, como fazem os formulários. */
const createTask = (title: string) => {
  clicks += 1;
  return tasksApi
    .create({ ...body(title), dependencyIds: [] }, `clique-${clicks}`)
    .catch(() => null);
};

describe('chave idempotente por tentativa', () => {
  it.each<Outcome>(['lost', 500, 503, 401, 429])(
    'reenviar o mesmo conteúdo depois de %s usa a mesma chave',
    async (failure) => {
      outcomes = [failure, failure, 201];
      const title = `Tarefa ${failure}`;
      await createTask(title);
      await createTask(title);
      await createTask(title);
      expect(new Set(keys).size).toBe(1);
    },
  );

  it('depois do sucesso, o mesmo conteúdo é um registro novo', async () => {
    outcomes = ['lost', 201, 201];
    await createTask('Café');
    await createTask('Café');
    await createTask('Café');
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('conteúdo alterado usa chave nova', async () => {
    outcomes = ['lost', 201];
    await createTask('Mercado');
    await createTask('Mercado e farmácia');
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('recusa definitiva não prende a chave', async () => {
    outcomes = [409, 201];
    await createTask('Recusada');
    await createTask('Recusada');
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('sem rede, a mensagem fica em português em qualquer tela', async () => {
    outcomes = ['lost'];
    await expect(tasksApi.create({ ...body('x'), dependencyIds: [] }, 'k')).rejects.toThrow(
      /Sem conexão com o servidor/,
    );
  });
});

describe('401 em rota privada leva ao login', () => {
  it.each([
    ['observações', () => observationsApi.summary({ from: '2026-12-01', to: '2026-12-02' })],
    ['orçamentos', () => financeBudgetsApi.get('2026-12')],
    ['registros pessoais', () => personalRecordsApi.list('opportunity')],
    ['estudos', () => studiesApi.areas()],
  ])('%s', async (_name, call) => {
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    outcomes = [401];
    await expect(call()).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
