// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdaptationHistory } from '@/features/adaptation/use-adaptation';
import { EMPTY_ALERT_FILTERS } from '@/features/decision/format';
import { useDecisionAlerts } from '@/features/decision/use-decision';
import {
  useIntelligenceDashboard,
  useIntelligenceTimeline,
} from '@/features/intelligence/use-intelligence';
import { failureMessage } from '@/features/planning/use-planning';
import { useReview } from '@/features/review/use-review';
import { useQuickTaskActions } from '@/features/today/use-today';
import { useStudies } from '@/features/studies/use-studies';
import { ApiError } from '@/lib/api';
import { fakeApi, offline, type Call } from './support/fake-api';

/** Segura a resposta da segunda página até o teste liberar. */
function slowSecondPage(filterOf: (call: Call) => string) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const handler = async (call: Call) => {
    const filter = filterOf(call);
    if (call.query.cursor === undefined) {
      return { data: [{ id: `${filter}-1` }], meta: { hasMore: true, nextCursor: 'c2' } };
    }
    await gate;
    return { data: [{ id: `${filter}-2` }], meta: { hasMore: false } };
  };
  return { handler, release: () => release() };
}

const idsOf = (items: readonly { id: string }[]) => items.map((item) => item.id);
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('página pedida antes de trocar o filtro é descartada', () => {
  let api: ReturnType<typeof fakeApi>;
  beforeEach(() => (api = fakeApi({})));
  afterEach(() => {
    expect(api.unexpected).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('alertas de decisão', async () => {
    const slow = slowSecondPage((call) => call.query.area ?? 'todas');
    api.on('GET /intelligence/alerts', slow.handler);
    const { result, rerender } = renderHook(
      ({ area }) => useDecisionAlerts({ ...EMPTY_ALERT_FILTERS, area }),
      {
        initialProps: { area: 'finance' },
      },
    );
    await waitFor(() => expect(idsOf(result.current.page.items)).toEqual(['finance-1']));
    act(() => result.current.loadMore());
    rerender({ area: 'health' });
    await waitFor(() => expect(idsOf(result.current.page.items)).toEqual(['health-1']));
    slow.release();
    await settle();
    expect(idsOf(result.current.page.items)).toEqual(['health-1']);
    expect(result.current.loadingMore).toBe(false);
    act(() => result.current.loadMore());
    await waitFor(() => expect(idsOf(result.current.page.items)).toEqual(['health-1', 'health-2']));
  });

  it('linha do tempo', async () => {
    const slow = slowSecondPage((call) => call.query.area ?? 'todas');
    api.on('GET /intelligence/timeline', slow.handler);
    const { result, rerender } = renderHook(
      ({ area }: { area: 'goals' | 'projects' }) => useIntelligenceTimeline(area),
      { initialProps: { area: 'goals' } as { area: 'goals' | 'projects' } },
    );
    await waitFor(() => expect(idsOf(result.current.page.items)).toEqual(['goals-1']));
    act(() => result.current.loadMore());
    rerender({ area: 'projects' });
    await waitFor(() => expect(idsOf(result.current.page.items)).toEqual(['projects-1']));
    slow.release();
    await settle();
    expect(idsOf(result.current.page.items)).toEqual(['projects-1']);
  });

  it('históricos recarregados', async () => {
    const adaptation = slowSecondPage(() => 'a');
    const review = slowSecondPage(() => 'r');
    api.on('GET /adaptation/history', adaptation.handler);
    api.on('GET /intelligence/reviews/saved', review.handler);
    api.on('GET /intelligence/reviews', { data: { snapshot: {}, saved: null } });
    const history = renderHook(() => useAdaptationHistory()).result;
    const weekly = renderHook(() => useReview('UTC')).result;
    await waitFor(() => expect(idsOf(history.current.items as never)).toEqual(['a-1']));
    await waitFor(() => expect(idsOf(weekly.current.history.items)).toEqual(['r-1']));
    act(() => {
      history.current.loadMore();
      weekly.current.loadHistoryMore();
    });
    act(() => {
      history.current.reload();
      weekly.current.reload();
    });
    await settle();
    adaptation.release();
    review.release();
    await settle();
    expect(idsOf(history.current.items as never)).toEqual(['a-1']);
    expect(idsOf(weekly.current.history.items)).toEqual(['r-1']);
  });
});

it('estudos: depois da última página não pede a mesma de novo', async () => {
  const api = fakeApi({
    'GET /studies/courses': { data: [] },
    'GET /studies/dashboard': { data: { summary: {} } },
    'GET /studies/sessions': (call) =>
      call.query.cursor === undefined
        ? { data: [{ id: 's1' }], meta: { hasMore: true, nextCursor: 'c2' } }
        : { data: [{ id: 's2' }], meta: { hasMore: false } },
  });
  const { result } = renderHook(() => useStudies('UTC'));
  const ids = () =>
    result.current.state.status === 'ready' ? idsOf(result.current.state.sessions) : [];
  await waitFor(() => expect(ids()).toEqual(['s1']));
  act(() => result.current.loadMore());
  await waitFor(() => expect(ids()).toEqual(['s1', 's2']));
  act(() => result.current.loadMore());
  await settle();
  expect(ids()).toEqual(['s1', 's2']);
  expect(api.unexpected).toEqual([]);
  vi.unstubAllGlobals();
});

describe('mensagens do planejamento', () => {
  it.each([
    [new ApiError(500, 'INTERNAL_ERROR', 'boom'), 'O servidor não conseguiu concluir agora.'],
    [new ApiError(429, 'RATE_LIMITED', 'x'), 'Muitas tentativas em pouco tempo.'],
    [new TypeError('Failed to fetch'), 'Sem conexão com o servidor.'],
    [new ApiError(409, 'CONFLICT', 'O ciclo mudou.'), 'O ciclo mudou.'],
  ])('%s sem código técnico', (error, expected) => {
    expect(failureMessage(error)).toContain(expected);
    expect(failureMessage(error)).not.toMatch(/[A-Z]+_[A-Z]+/);
  });
});

describe('sem rede, as telas explicam em português', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leituras', async () => {
    fakeApi({
      'GET /intelligence/alerts': offline,
      'GET /intelligence/dashboard': offline,
      'GET /intelligence/timeline': offline,
      'GET /adaptation/history': offline,
      'GET /intelligence/reviews': offline,
      'GET /intelligence/reviews/saved': offline,
    });
    const views = [
      renderHook(() => useDecisionAlerts({ ...EMPTY_ALERT_FILTERS, area: 'finance' })).result,
      renderHook(() => useIntelligenceDashboard(4)).result,
      renderHook(() => useIntelligenceTimeline()).result,
      renderHook(() => useAdaptationHistory()).result,
      renderHook(() => useReview('UTC')).result,
    ];
    await waitFor(() => views.forEach((view) => expect(view.current.message).not.toBeNull()));
    expect(views.map((view) => view.current.message)).toEqual(
      views.map(() => 'Sem conexão com o servidor. Verifique a internet e tente novamente.'),
    );
  });

  it('ação rápida numa tarefa', async () => {
    fakeApi({ 'POST /tasks/t1/complete': offline });
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useQuickTaskActions(onSuccess));
    await act(() => result.current.complete('t1', 1));
    expect(result.current.error).toContain('Sem conexão com o servidor.');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
