// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  submitAdaptationDecision,
  useAdaptationDashboard,
} from '@/features/adaptation/use-adaptation';
import { useSession } from '@/features/auth/use-session';
import { useSessions } from '@/features/auth/use-sessions';
import { useDashboard } from '@/features/dashboard/use-dashboard';
import {
  useAlertStateMutation,
  useDecisionDashboard,
  useDecisionDecisions,
  useDecisionReviews,
} from '@/features/decision/use-decision';
import { useExecution } from '@/features/execution/use-execution';
import {
  useIntelligenceDashboard,
  useIntelligenceTimeline,
} from '@/features/intelligence/use-intelligence';
import { useMap } from '@/features/map/use-map';
import { usePlanningDashboard, usePlanningResource } from '@/features/planning/use-planning';
import { localDateIn } from '@/features/studies/time';
import { useStudies } from '@/features/studies/use-studies';
import { useQuickTaskActions, useToday } from '@/features/today/use-today';
import {
  saveWeeklyPlan,
  useWeeklyPlan,
  weeklyPlanError,
} from '@/features/weekly-plan/use-weekly-plan';
import { ApiError, setCsrfToken, tasksApi } from '@/lib/api';
import { failure, fakeApi, offline } from './support/fake-api';

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  setCsrfToken(null);
  localStorage.clear();
  api = fakeApi({});
});
afterEach(() => {
  expect(api.unexpected).toEqual([]);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const DOWN = failure(503, 'INTERNAL', 'Fora do ar.');
const EMPTY = { data: [], meta: { hasMore: false } };

describe('sessão', () => {
  const ACCOUNT = { user: { id: 'u' }, counts: { passkeys: 1, activeSessions: 1 } };
  const open = async () => {
    api.on('GET /auth/me', { data: ACCOUNT });
    const view = renderHook(() => useSession()).result;
    await waitFor(() => expect(view.current.state.status).toBe('authenticated'));
    return view;
  };

  it('sem login fica anônima; sem rede avisa e permite tentar de novo', async () => {
    api.on('GET /auth/me', failure(401, 'UNAUTHENTICATED'));
    const anonymous = renderHook(() => useSession()).result;
    await waitFor(() => expect(anonymous.current.state.status).toBe('anonymous'));

    api.on('GET /auth/me', offline);
    const view = renderHook(() => useSession()).result;
    await waitFor(() => expect(view.current.state.status).toBe('error'));
    await act(() => view.current.refresh());
    expect(view.current.state).toMatchObject({
      status: 'error',
      message: expect.stringContaining('conexão'),
    });
    api.on('GET /auth/me', { data: ACCOUNT });
    await act(() => view.current.refresh());
    expect(view.current.state).toMatchObject({ status: 'authenticated', user: { id: 'u' } });
  });

  it('401 com a tela aberta expira sem perder a conta e apaga o que é privado', async () => {
    const view = await open();
    localStorage.setItem('personal-os:daily-reflection:2026-01-01', 'texto');
    localStorage.setItem('personal-os:theme', 'dark');
    api.on('GET /tasks', failure(401, 'UNAUTHENTICATED'));
    await act(async () => {
      await Promise.allSettled([tasksApi.list(), tasksApi.list()]);
    });
    expect(view.current.state).toMatchObject({ status: 'expired', user: { id: 'u' } });
    expect(Object.keys(localStorage)).toEqual(['personal-os:theme']);

    api.on('GET /auth/me', offline);
    await act(async () => {
      await expect(view.current.refresh()).rejects.toThrow('Sem conexão');
    });
    expect(view.current.state.status).toBe('expired');
    api.on('GET /auth/me', { data: ACCOUNT });
    await act(() => view.current.refresh());
    expect(view.current.state.status).toBe('authenticated');
  });

  it('sair conclui mesmo se a sessão já caiu, mas não finge sucesso sem rede', async () => {
    const view = await open();
    api.on('POST /auth/logout', offline);
    await act(async () => {
      await expect(view.current.signOut(false)).rejects.toThrow('Sem conexão');
    });
    expect(view.current.state.status).toBe('authenticated');
    api.on('POST /auth/logout-all', failure(401, 'UNAUTHENTICATED'));
    await act(() => view.current.signOut(true));
    expect(view.current.state).toEqual({ status: 'anonymous' });
  });

  it('lista de sessões: erro, nova tentativa e revogação', async () => {
    api.on('GET /auth/sessions', DOWN);
    const view = renderHook(() => useSessions()).result;
    await waitFor(() =>
      expect(view.current.state).toEqual({ status: 'error', message: 'Fora do ar.' }),
    );
    api.on('GET /auth/sessions', offline);
    act(() => view.current.reload());
    await waitFor(() =>
      expect(view.current.state).toMatchObject({
        message: expect.stringContaining('Tente novamente'),
      }),
    );
    api.on('GET /auth/sessions', { data: [{ id: 's1' }, { id: 's2' }] });
    act(() => view.current.reload());
    await waitFor(() => expect(view.current.state.status).toBe('ready'));
    api.on('DELETE /auth/sessions/s1', { data: { revoked: true } });
    await act(() => view.current.revoke('s1'));
    expect(view.current.state).toEqual({ status: 'ready', sessions: [{ id: 's2' }] });
    api.on('DELETE /auth/sessions/s2', DOWN);
    await act(async () => {
      await expect(view.current.revoke('s2')).rejects.toThrow('Fora do ar.');
    });
    expect(view.current.state).toEqual({ status: 'ready', sessions: [{ id: 's2' }] });
  });
});

describe('visão geral e mapa', () => {
  it('módulo secundário fora do ar vira ausência, não erro da tela', async () => {
    vi.stubGlobal(
      'fetch',
      ((original) => async (url: string, init: RequestInit) => {
        if (url === '/api/v1/health')
          return Response.json({
            status: 'ok',
            db: 'ok',
            time: '2026-01-01T00:00:00.000Z',
            version: '0.1.0',
          });
        return original(url, init);
      })(fetch),
    );
    api.on('GET /goals/dashboard', DOWN);
    api.on('GET /intelligence/life-dashboard', DOWN);
    api.on('GET /studies/dashboard', {
      data: { summary: { totalMinutes: 90, sessionCount: 2, daysStudied: 1 } },
    });
    api.on('GET /studies/sessions', { data: Array.from({ length: 7 }, (_, id) => ({ id })) });
    const view = renderHook(() => useDashboard(localDateIn('UTC', new Date()))).result;
    await waitFor(() => expect(view.current.state.status).not.toBe('loading'));
    expect(view.current.state).toMatchObject({
      status: 'ready',
      goals: null,
      life: null,
      studies: { totalMinutes: 90 },
    });
    expect(
      (view.current.state as { studies: { recentSessions: unknown[] } }).studies.recentSessions,
    ).toHaveLength(5);
    api.on('GET /studies/sessions', DOWN);
    act(() => view.current.reload());
    await waitFor(() => expect(view.current.state.status).toBe('error'));
  });

  it('mapa avisa quando alguma lista veio cortada', async () => {
    api.on('GET /goals', DOWN);
    api.on('GET /projects', EMPTY);
    api.on('GET /tasks', { data: [{ id: 't' }], meta: { hasMore: true } });
    const view = renderHook(() => useMap()).result;
    await waitFor(() => expect(view.current.status).toBe('error'));
    expect(view.current.data).toBeNull();
    api.on('GET /goals', EMPTY);
    act(() => view.current.reload());
    await waitFor(() =>
      expect(view.current.data).toMatchObject({ partial: true, tasks: [{ id: 't' }] }),
    );
  });
});

describe('decisão, inteligência e adaptação', () => {
  it('período só vai para a API quando está completo', async () => {
    api.on('GET /intelligence/life-dashboard', { data: { ok: 1 } });
    const { result, rerender } = renderHook(
      ({ to }: { to: string | undefined }) => useDecisionDashboard('custom', '2026-01-01', to),
      { initialProps: { to: undefined as string | undefined } },
    );
    await waitFor(() => expect(result.current.data).toEqual({ ok: 1 }));
    rerender({ to: '2026-01-31' });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(api.calls('GET /intelligence/life-dashboard').map((call) => call.query)).toEqual([
      { comparison: 'custom' },
      { comparison: 'custom', from: '2026-01-01', to: '2026-01-31' },
    ]);
  });

  it('cada bloco de decisões falha sozinho', async () => {
    api.on('GET /intelligence/recommendations', DOWN);
    api.on('GET /intelligence/next-actions', { data: [{ id: 'n1' }], meta: { hasMore: false } });
    api.on('GET /intelligence/cross-domain', {
      data: [],
      meta: { hasMore: false, catalog: [{ id: 'c' }] },
    });
    api.on('GET /intelligence/catalog', { data: [{ id: 'c' }] });
    const view = renderHook(() => useDecisionDecisions('month', undefined, undefined)).result;
    await waitFor(() => expect(view.current.recommendations.message).toBe('Fora do ar.'));
    await waitFor(() => expect(view.current.nextActions.page.items).toHaveLength(1));
    expect(view.current.crossDomain.data?.catalog).toEqual([{ id: 'c' }]);
    expect(view.current.catalog.data).toEqual([{ id: 'c' }]);
  });

  it('revisão de desempenho repete a consulta ao recarregar', async () => {
    api.on('GET /intelligence/performance-review', DOWN);
    const view = renderHook(() =>
      useDecisionReviews('weekly', undefined, undefined, undefined),
    ).result;
    await waitFor(() => expect(view.current.message).toBe('Fora do ar.'));
    api.on('GET /intelligence/performance-review', { data: { kind: 'weekly' } });
    act(() => view.current.reload());
    await waitFor(() => expect(view.current.data).toEqual({ kind: 'weekly' }));
    expect(view.current.message).toBeNull();
  });

  it('reconhecer e dispensar alerta: sucesso, recusa e fim do estado ocupado', async () => {
    const alert = { id: 'al', stateVersion: null } as never;
    api.on('POST /intelligence/alerts/al/acknowledge', { data: { state: 'acknowledged' } });
    api.on('POST /intelligence/alerts/al/dismiss', failure(409, 'CONFLICT', 'O alerta mudou.'));
    const view = renderHook(() => useAlertStateMutation()).result;
    let answer: unknown;
    await act(async () => (answer = await view.current.changeState(alert, 'acknowledged')));
    expect(answer).toEqual({ state: 'acknowledged' });
    await act(async () => (answer = await view.current.changeState(alert, 'dismissed')));
    expect(answer).toBeNull();
    expect(view.current).toMatchObject({ message: 'O alerta mudou.', pendingIds: [] });
    act(() => view.current.clearMessage());
    expect(view.current.message).toBeNull();
  });

  it('painel de inteligência e linha do tempo recarregam depois de falhar', async () => {
    api.on('GET /intelligence/dashboard', DOWN);
    api.on('GET /intelligence/timeline', DOWN);
    const panel = renderHook(() => useIntelligenceDashboard(4)).result;
    const timeline = renderHook(() => useIntelligenceTimeline()).result;
    await waitFor(() =>
      expect(panel.current).toMatchObject({ message: 'Fora do ar.', data: null }),
    );
    await waitFor(() => expect(timeline.current.status).toBe('error'));
    api.on('GET /intelligence/dashboard', { data: { weeks: 4 } });
    api.on('GET /intelligence/timeline', EMPTY);
    act(() => {
      panel.current.reload();
      timeline.current.reload();
    });
    await waitFor(() => expect(panel.current.data).toEqual({ weeks: 4 }));
    await waitFor(() => expect(timeline.current.status).toBe('ready'));
  });

  it('adaptação: painel por período e decisão com versão', async () => {
    api.on('GET /adaptation/dashboard', { data: { ok: 1 } });
    const selection = { comparison: 'custom', from: '2026-01-01', to: '2026-01-31' } as const;
    const view = renderHook(() => useAdaptationDashboard(selection)).result;
    await waitFor(() => expect(view.current.data).toEqual({ ok: 1 }));
    expect(api.calls('GET /adaptation/dashboard')[0]?.query).toEqual(selection);
    api.on('POST /adaptation/decisions', { data: { id: 'd' } });
    await submitAdaptationDecision({ version: 2 } as never);
    const sent = api.calls('POST /adaptation/decisions')[0];
    expect(sent?.headers['if-match']).toBe('2');
    expect(sent?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('execução e estudos', () => {
  it('painel fora do ar fica sem dado; a linha do tempo pagina, filtra e preserva a lista', async () => {
    api.on('GET /projects', DOWN);
    api.on('GET /execution/dashboard', DOWN);
    api.on('GET /execution/timeline', (call) =>
      call.query.cursor === undefined
        ? { data: [{ id: 'e1' }], meta: { hasMore: true, nextCursor: 'c2', truncated: true } }
        : { data: [{ id: 'e1' }, { id: 'e2' }], meta: { hasMore: true, nextCursor: 'c3' } },
    );
    const view = renderHook(() => useExecution('UTC')).result;
    await waitFor(() => expect(view.current.timeline.status).toBe('ready'));
    await waitFor(() => expect(view.current.dashboard.loading).toBe(false));
    expect(view.current.dashboard.data).toBeNull();
    expect(view.current.projects).toEqual([]);
    act(() => view.current.loadMoreTimeline());
    await waitFor(() => expect(view.current.timeline.page.items).toHaveLength(2));
    expect(view.current.timeline.page.truncated).toBe(true);
    api.on('GET /execution/timeline', DOWN);
    act(() => view.current.loadMoreTimeline());
    await waitFor(() =>
      expect(view.current.timeline.message).toBe('Não foi possível carregar mais eventos.'),
    );
    expect(view.current.timeline.page.items).toHaveLength(2);
    act(() => view.current.setProjectId('p1'));
    await waitFor(() => expect(view.current.timeline.status).toBe('error'));
    expect(api.calls('GET /execution/timeline').at(-1)?.query.projectId).toBe('p1');
    expect(api.calls('GET /execution/dashboard').at(-1)?.query.projectId).toBe('p1');
  });

  it('estudos: período, curso, sessão encerrada e falha ao paginar', async () => {
    api.on('GET /studies/courses', EMPTY);
    api.on('GET /studies/dashboard', { data: {} });
    api.on('GET /studies/sessions', (call) =>
      call.query.cursor === undefined
        ? { data: [{ id: 's1' }], meta: { hasMore: true, nextCursor: 'c2' } }
        : failure(500, 'INTERNAL'),
    );
    const view = renderHook(() => useStudies('UTC')).result;
    await waitFor(() => expect(view.current.state.status).toBe('ready'));
    act(() => {
      view.current.setPeriodDays(7);
      view.current.setCourseId('c1');
    });
    await waitFor(() => expect(view.current.state.status).toBe('ready'));
    const query = api.calls('GET /studies/sessions').at(-1)?.query;
    expect(query?.courseId).toBe('c1');
    expect(Date.parse(query?.to ?? '') - Date.parse(query?.from ?? '')).toBe(6 * 86_400_000);
    act(() => view.current.loadMore());
    await waitFor(() =>
      expect(view.current.state).toMatchObject({
        message: 'Não foi possível carregar mais sessões. Tente novamente.',
        sessionExpired: false,
      }),
    );
    api.on('GET /studies/sessions', failure(401, 'UNAUTHENTICATED'));
    act(() => view.current.reload());
    await waitFor(() => expect(view.current.state).toMatchObject({ sessionExpired: true }));
  });
});

describe('planejamento e semana', () => {
  it('painel e recurso genérico: erro, nova tentativa e troca de dependência', async () => {
    api.on('GET /planning/dashboard', DOWN);
    const panel = renderHook(() => usePlanningDashboard()).result;
    await waitFor(() => expect(panel.current.status).toBe('error'));
    expect(panel.current.error).toContain('O servidor não conseguiu concluir');
    api.on('GET /planning/dashboard', { data: { ok: 1 } });
    act(() => panel.current.reload());
    await waitFor(() => expect(panel.current).toMatchObject({ data: { ok: 1 }, error: null }));

    const loader = vi.fn((id: string) =>
      id === 'ruim' ? Promise.reject(new Error('Ciclo inválido.')) : Promise.resolve(id),
    );
    const { result, rerender } = renderHook(
      ({ id }) => usePlanningResource(() => loader(id), [id]),
      { initialProps: { id: 'a' } },
    );
    await waitFor(() => expect(result.current.data).toBe('a'));
    rerender({ id: 'ruim' });
    await waitFor(() => expect(result.current.error).toBe('Ciclo inválido.'));
    rerender({ id: 'b' });
    await waitFor(() => expect(result.current).toMatchObject({ data: 'b', error: null }));
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it('semana: leitura, conflito ao gravar e mensagens', async () => {
    api.on('GET /weekly-plan', DOWN);
    const view = renderHook(() => useWeeklyPlan('2026-01-05')).result;
    await waitFor(() => expect(view.current.error).toBe('Fora do ar.'));
    api.on('GET /weekly-plan', { data: { version: 1 } });
    act(() => view.current.reload());
    await waitFor(() =>
      expect(view.current).toMatchObject({ status: 'ready', data: { version: 1 } }),
    );
    expect(api.calls('GET /weekly-plan')[0]?.query).toEqual({ weekStart: '2026-01-05' });
    api.on('PUT /weekly-plan', failure(409, 'CONFLICT', 'x'));
    const error: unknown = await saveWeeklyPlan({} as never, 1).catch((cause: unknown) => cause);
    expect(weeklyPlanError(error)).toContain('Recarregue a semana');
    expect(weeklyPlanError(new ApiError(400, 'VALIDATION_ERROR', 'Escolha até três.'))).toBe(
      'Escolha até três.',
    );
    expect(weeklyPlanError('?')).toBe('Não foi possível concluir a operação.');
  });
});

describe('Hoje', () => {
  const ROUTES = {
    'GET /execution/dashboard': { data: { generatedAt: '2026-01-01T10:00:00.000Z' } },
    'GET /intelligence/dashboard': { data: { generatedAt: '2026-01-01T12:00:00.000Z' } },
    'GET /planning/dashboard': DOWN,
    'GET /planning/capacity/profile': { data: null },
    'GET /tasks': EMPTY,
    'GET /intelligence/alerts': EMPTY,
    'GET /intelligence/next-actions': EMPTY,
    'GET /observations': EMPTY,
    'GET /studies/sessions': EMPTY,
  };

  it('um bloco fora do ar não derruba os outros e recarregar consulta tudo', async () => {
    for (const [route, reply] of Object.entries(ROUTES)) api.on(route, reply);
    const view = renderHook(() =>
      useToday('UTC', { planning: true, execution: true, capture: true }),
    ).result;
    await waitFor(() => expect(view.current.updatedAt).toBe('2026-01-01T12:00:00.000Z'));
    await waitFor(() => expect(view.current.strategy.message).toBe('Fora do ar.'));
    await waitFor(() => expect(view.current.tasks.loading).toBe(false));
    expect(api.calls('GET /observations')[0]?.query).toEqual({
      from: view.current.today,
      to: view.current.today,
      limit: '5',
    });
    act(() => view.current.reload());
    await waitFor(() => {
      for (const route of Object.keys(ROUTES)) expect(api.calls(route), route).toHaveLength(2);
    });
    await waitFor(() => expect(view.current.studySessions.loading).toBe(false));
  });

  it('ações rápidas enviam a versão; recusa aparece e não recarrega', async () => {
    const onSuccess = vi.fn();
    const view = renderHook(() => useQuickTaskActions(onSuccess)).result;
    api.on('PATCH /tasks/t1', { data: { id: 't1' } });
    api.on('POST /tasks/t1/complete', failure(409, 'CONFLICT', 'A tarefa mudou.'));
    await act(() => view.current.start('t1', 2));
    await act(() => view.current.postpone('t1', 3, '2026-01-31'));
    expect(view.current.message).toBe('Tarefa adiada para 2026-02-01.');
    expect(api.calls('PATCH /tasks/t1').map((call) => call.body)).toEqual([
      { status: 'in_progress', version: 2 },
      { dueDate: '2026-02-01', version: 3 },
    ]);
    expect(onSuccess).toHaveBeenCalledTimes(2);
    await act(() => view.current.complete('t1', 4));
    expect(view.current).toMatchObject({ busy: false, message: null, error: 'A tarefa mudou.' });
    expect(onSuccess).toHaveBeenCalledTimes(2);
  });
});
