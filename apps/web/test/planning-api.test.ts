import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  executionApi,
  projectsApi,
  setCsrfToken,
  subscribeToUnauthorized,
  tasksApi,
} from '@/lib/api';
import { PROJECT_ID, TASK_ID, project, task, timelineEvent } from './planning-fixtures';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function envelope(data: unknown, meta: Record<string, unknown> = { requestId: 'test' }) {
  return { data, meta };
}

function headersOf(init: RequestInit | undefined): Record<string, string> {
  return (init?.headers ?? {}) as Record<string, string>;
}

beforeEach(() => {
  setCsrfToken('csrf');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

describe('cliente HTTP de Projetos, Tarefas e Execução', () => {
  it('lê listas paginadas pelo envelope padrão e monta filtros sem valores vazios', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(
          jsonResponse(
            200,
            envelope([project], { requestId: 'test', nextCursor: 'active:next', hasMore: true }),
          ),
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const page = await projectsApi.list({ status: 'active', search: 'teste', limit: 25 });
    expect(page.items).toEqual([project]);
    expect(page.nextCursor).toBe('active:next');
    expect(page.hasMore).toBe(true);

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/projects?status=active&search=teste&limit=25');
  });

  it('envia idempotência, versão e cabeçalhos de concorrência nas mutações de projeto', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(200, envelope(project))));
    vi.stubGlobal('fetch', fetchMock);

    await projectsApi.create(
      { title: 'Projeto', goalIds: [], milestones: [], status: 'planned', priority: 'medium' },
      'key-create',
    );
    await projectsApi.update(
      PROJECT_ID,
      { title: 'Projeto ajustado', version: 3 },
      'key-update',
      3,
    );
    await projectsApi.setGoals(PROJECT_ID, [project.goalIds[0] ?? ''], 3, 'key-goals');
    await projectsApi.remove(PROJECT_ID, 3);

    expect(fetchMock.mock.calls.map((call) => (call as [string, RequestInit])[0])).toEqual([
      '/api/v1/projects',
      `/api/v1/projects/${PROJECT_ID}`,
      `/api/v1/projects/${PROJECT_ID}/goals`,
      `/api/v1/projects/${PROJECT_ID}`,
    ]);
    const methods = fetchMock.mock.calls.map(
      (call) => headersOf((call as [string, RequestInit])[1])['X-CSRF-Token'] !== undefined,
    );
    expect(methods.every(Boolean)).toBe(true);
    expect(
      headersOf((fetchMock.mock.calls[0] as [string, RequestInit])[1])['Idempotency-Key'],
    ).toBe('key-create');
    expect(headersOf((fetchMock.mock.calls[1] as [string, RequestInit])[1])['If-Match']).toBe('3');
    expect(headersOf((fetchMock.mock.calls[3] as [string, RequestInit])[1])['If-Match']).toBe('3');
  });

  it('conclui tarefa e substitui dependências com versão explícita', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(200, envelope(task))));
    vi.stubGlobal('fetch', fetchMock);

    await tasksApi.complete(TASK_ID, 2, 'key-complete');
    await tasksApi.setDependencies(TASK_ID, [], 2, 'key-deps');

    const [completeUrl, completeInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const [depsUrl, depsInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(completeUrl).toBe(`/api/v1/tasks/${TASK_ID}/complete`);
    expect(depsUrl).toBe(`/api/v1/tasks/${TASK_ID}/dependencies`);
    expect(JSON.parse(String(completeInit.body))).toEqual({ version: 2 });
    expect(JSON.parse(String(depsInit.body))).toEqual({ dependencyIds: [], version: 2 });
    expect(headersOf(completeInit)['If-Match']).toBe('2');
    expect(headersOf(depsInit)['Idempotency-Key']).toBe('key-deps');
  });

  it('consulta dashboard e linha do tempo da execução', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, envelope({ date: '2026-11-21', signals: {}, nextAction: null })),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, envelope([timelineEvent], { requestId: 'test', hasMore: false })),
      );
    vi.stubGlobal('fetch', fetchMock);

    const dashboard = await executionApi.dashboard({ date: '2026-11-21', projectId: PROJECT_ID });
    const timeline = await executionApi.timeline({ from: '2026-11-01', to: '2026-11-21' });

    expect(dashboard).toMatchObject({ date: '2026-11-21', nextAction: null });
    expect(timeline.items).toEqual([timelineEvent]);
    expect(fetchMock.mock.calls.map((call) => (call as [string, RequestInit])[0])).toEqual([
      `/api/v1/execution/dashboard?date=2026-11-21&projectId=${PROJECT_ID}`,
      '/api/v1/execution/timeline?from=2026-11-01&to=2026-11-21',
    ]);
  });

  it('encerra a sessão local apenas em 401 de rotas protegidas do planejamento', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(
            jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'expirada' } }),
          ),
        ),
    );

    await expect(projectsApi.list()).rejects.toBeInstanceOf(ApiError);
    await expect(tasksApi.list()).rejects.toMatchObject({ status: 401 });
    await expect(executionApi.dashboard()).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    await expect(projectsApi.list()).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
