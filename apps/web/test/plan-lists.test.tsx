// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGoals } from '@/features/goals/use-goals';
import { useProjects } from '@/features/projects/use-projects';
import { useTasks } from '@/features/tasks/use-tasks';
import { failure, fakeApi, offline, type Call } from './support/fake-api';

/** O que as três listas têm em comum; cada tela completa com as suas ações. */
interface ListController {
  state: { status: string; message?: string; sessionExpired?: boolean; page?: Page };
  detail: { status: string; message?: string; data?: unknown };
  mutation: { busy: boolean; message: string | null; error: string | null };
  loadingMore: boolean;
  loadMoreError: string | null;
  setFilter: (key: never, value: never) => void;
  loadMore: () => void;
  select: (id: string | null) => void;
  clearMutation: () => void;
  [action: string]: unknown;
}
interface Page {
  items: { id: string }[];
  hasMore: boolean;
  truncated?: boolean;
}

type Action = readonly [action: string, args: readonly unknown[], target: string, message: string];

const ITEM = { id: 'x1', version: 3 };
const LISTS = [
  {
    name: 'metas',
    use: useGoals as unknown as () => ListController,
    path: '/goals',
    search: 'q',
    loadError: 'Não foi possível carregar os objetivos. Tente novamente.',
    moreError: 'Não foi possível carregar mais objetivos.',
    detailError: 'Não foi possível carregar este objetivo.',
    actions: [
      ['create', [{ title: 'n' }], 'POST /goals', 'Objetivo criado.'],
      ['update', [ITEM, { title: 'n' }], 'PATCH /goals/x1', 'Objetivo atualizado.'],
      ['setStatus', [ITEM, 'complete'], 'POST /goals/x1/complete', 'Objetivo concluído.'],
      ['setStatus', [ITEM, 'reopen'], 'POST /goals/x1/reopen', 'Objetivo reaberto.'],
      ['setStatus', [ITEM, 'archive'], 'POST /goals/x1/archive', 'Objetivo arquivado.'],
      ['setProgress', [ITEM, 40], 'POST /goals/x1/progress', 'Progresso atualizado.'],
      ['addMilestone', [ITEM, { title: 'm' }], 'POST /goals/x1/milestones', 'Marco adicionado.'],
      [
        'updateMilestone',
        [ITEM, 'm1', 3, { status: 'done' }],
        'PATCH /goals/x1/milestones/m1',
        'Marco atualizado.',
      ],
    ],
  },
  {
    name: 'projetos',
    use: useProjects as unknown as () => ListController,
    path: '/projects',
    search: 'search',
    loadError: 'Não foi possível carregar os projetos. Tente novamente.',
    moreError: 'Não foi possível carregar mais projetos.',
    detailError: 'Não foi possível carregar este projeto.',
    actions: [
      ['create', [{ title: 'n' }], 'POST /projects', 'Projeto criado.'],
      ['update', [ITEM, { title: 'n' }], 'PATCH /projects/x1', 'Projeto atualizado.'],
      ['remove', [ITEM], 'DELETE /projects/x1', 'Projeto excluído.'],
      ['setGoals', [ITEM, ['g1']], 'PUT /projects/x1/goals', 'Vínculos com objetivos atualizados.'],
      ['addMilestone', [ITEM, { title: 'm' }], 'POST /projects/x1/milestones', 'Marco adicionado.'],
      [
        'updateMilestone',
        [ITEM, 'm1', 3, { title: 'm' }],
        'PATCH /projects/x1/milestones/m1',
        'Marco atualizado.',
      ],
    ],
  },
  {
    name: 'tarefas',
    use: useTasks as unknown as () => ListController,
    path: '/tasks',
    search: 'search',
    loadError: 'Não foi possível carregar as tarefas. Tente novamente.',
    moreError: 'Não foi possível carregar mais tarefas.',
    detailError: 'Não foi possível carregar esta tarefa.',
    actions: [
      ['create', [{ title: 'n' }], 'POST /tasks', 'Tarefa criada.'],
      ['update', [ITEM, { title: 'n' }], 'PATCH /tasks/x1', 'Tarefa atualizada.'],
      ['complete', [ITEM], 'POST /tasks/x1/complete', 'Tarefa concluída.'],
      [
        'setDependencies',
        [ITEM, ['t2']],
        'PUT /tasks/x1/dependencies',
        'Dependências atualizadas.',
      ],
      ['remove', [ITEM], 'DELETE /tasks/x1', 'Tarefa excluída.'],
    ],
  },
] as const;

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  const empty = { data: [], meta: { hasMore: false } };
  api = fakeApi({
    'GET /goals': empty,
    'GET /goals/areas': { data: [] },
    'GET /goals/dashboard': { data: {} },
    'GET /projects': empty,
    'GET /tasks': empty,
  });
});
afterEach(() => {
  expect(api.unexpected).toEqual([]);
  vi.unstubAllGlobals();
});

describe.each(LISTS)('$name', (list) => {
  const route = `GET ${list.path}`;
  const ids = (view: { current: ListController }) =>
    view.current.state.page?.items.map((item) => item.id);

  const open = async () => {
    const view = renderHook(() => list.use()).result;
    await waitFor(() => expect(view.current.state.status).toBe('ready'));
    return view;
  };

  it('sessão encerrada e falha comum têm mensagens diferentes', async () => {
    api.on(route, failure(401, 'UNAUTHENTICATED'));
    const { result } = renderHook(() => list.use());
    await waitFor(() => expect(result.current.state.status).toBe('error'));
    expect(result.current.state).toMatchObject({
      sessionExpired: true,
      message: 'Sua sessão expirou. Entre novamente para continuar.',
    });
    api.on(route, failure(500, 'INTERNAL'));
    act(() => (result.current.reload as () => void)());
    await waitFor(() => expect(result.current.state.message).toBe(list.loadError));
    expect(result.current.state.sessionExpired).toBe(false);
  });

  it('a busca vai sem espaços e fecha o detalhe aberto', async () => {
    api.on(`GET ${list.path}/x1`, { data: { id: 'x1' } });
    const view = await open();
    act(() => view.current.select('x1'));
    await waitFor(() => expect(view.current.detail.status).toBe('ready'));
    act(() => view.current.setFilter(list.search as never, '  ler  ' as never));
    expect(view.current.detail).toEqual({ status: 'idle' });
    await waitFor(() =>
      expect(api.calls(route).some((call) => call.query[list.search] === 'ler')).toBe(true),
    );
  });

  it('página seguinte entra sem repetir itens e mantém o aviso de lista cortada', async () => {
    api.on(route, (call: Call) =>
      call.query.cursor === undefined
        ? {
            data: [{ id: 'a' }, { id: 'b' }],
            meta: { hasMore: true, nextCursor: 'c2', truncated: true },
          }
        : { data: [{ id: 'b' }, { id: 'c' }], meta: { hasMore: false } },
    );
    const view = await open();
    act(() => view.current.loadMore());
    expect(view.current.loadingMore).toBe(true);
    await waitFor(() => expect(ids(view)).toEqual(['a', 'b', 'c']));
    expect(view.current.state.page).toMatchObject({ hasMore: false, truncated: true });
    const before = api.calls(route).length;
    act(() => view.current.loadMore());
    expect(api.calls(route)).toHaveLength(before);
  });

  it('falha na página seguinte preserva o que já está na tela', async () => {
    api.on(route, (call: Call) =>
      call.query.cursor === undefined
        ? { data: [{ id: 'a' }], meta: { hasMore: true, nextCursor: 'c2' } }
        : failure(500, 'INTERNAL'),
    );
    const view = await open();
    act(() => view.current.loadMore());
    await waitFor(() => expect(view.current.loadMoreError).toBe(list.moreError));
    expect(ids(view)).toEqual(['a']);
    expect(view.current.loadingMore).toBe(false);
  });

  it('detalhe: mensagem da API, ou a da tela quando falta rede', async () => {
    api.on(`GET ${list.path}/x1`, failure(404, 'NOT_FOUND', 'Não existe mais.'));
    const view = await open();
    act(() => view.current.select('x1'));
    await waitFor(() => expect(view.current.detail.message).toBe('Não existe mais.'));
    api.on(`GET ${list.path}/x2`, offline);
    act(() => view.current.select('x2'));
    await waitFor(() => expect(view.current.detail.message).toBe(list.detailError));
    act(() => view.current.select(null));
    expect(view.current.detail).toEqual({ status: 'idle' });
  });

  it.each(list.actions as readonly Action[])(
    '%s %j: grava, avisa e recarrega; recusa mostra o motivo',
    async (...row) => {
      const [action, args, target, message] = row;
      api.on(target, failure(409, 'CONFLICT', 'Mudou em outra aba.'));
      const view = await open();
      const run = () =>
        (view.current[action] as (...a: readonly unknown[]) => Promise<boolean>)(...args);
      let ok: boolean | undefined;
      await act(async () => (ok = await run()));
      expect(ok).toBe(false);
      expect(view.current.mutation).toEqual({
        busy: false,
        message: null,
        error: 'Mudou em outra aba.',
      });

      api.on(target, { data: { id: 'x1' } });
      const reads = api.calls(route).length;
      await act(async () => (ok = await run()));
      expect(ok).toBe(true);
      expect(view.current.mutation).toEqual({ busy: false, message, error: null });
      await waitFor(() => expect(api.calls(route).length).toBeGreaterThan(reads));
      const sent = api.calls(target).at(-1);
      if (args[0] === ITEM && action !== 'addMilestone')
        expect(sent?.headers['if-match']).toBe('3');
      act(() => view.current.clearMutation());
      expect(view.current.mutation.message).toBeNull();
      await waitFor(() => expect(view.current.state.status).toBe('ready'));
    },
  );
});

it('listas auxiliares fora do ar não escondem projetos nem tarefas', async () => {
  api.on('GET /goals', failure(500, 'INTERNAL'));
  const projects = renderHook(() => useProjects()).result;
  await waitFor(() => expect(projects.current.state).toMatchObject({ status: 'ready', goals: [] }));
  api.on('GET /projects', failure(500, 'INTERNAL'));
  const tasks = renderHook(() => useTasks()).result;
  await waitFor(() =>
    expect(tasks.current.state).toMatchObject({ status: 'ready', goals: [], projects: [] }),
  );
});
