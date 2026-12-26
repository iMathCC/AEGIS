// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReview } from '@/features/review/use-review';
import { failure, fakeApi, offline } from './support/fake-api';

const EMPTY = { worked: null, didntWork: null, learned: null, change: null, focus: null };
const saved = (overrides: Record<string, unknown> = {}) => ({
  id: 'r1',
  version: 1,
  reflections: { ...EMPTY, worked: 'Rotina' },
  snapshot: { weekStart: '2026-11-23' },
  ...overrides,
});

const WEEK = 'GET /intelligence/reviews';
const LIST = 'GET /intelligence/reviews/saved';
const SAVE = 'POST /intelligence/reviews';

describe('revisão semanal', () => {
  let api: ReturnType<typeof fakeApi>;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-11-26T15:00:00.000Z'), toFake: ['Date'] });
    api = fakeApi({
      [WEEK]: { data: { snapshot: { weekStart: '2026-11-23' }, saved: null } },
      [LIST]: { data: [], meta: { hasMore: false } },
    });
  });
  afterEach(() => {
    expect(api.unexpected).toEqual([]);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function open() {
    const view = renderHook(() => useReview('America/Sao_Paulo'));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    return view.result;
  }

  it('calcula a semana corrente e a anterior', async () => {
    const review = await open();
    expect(api.calls(WEEK)[0]?.query).toEqual({ weekStart: '2026-11-23' });
    act(() => review.current.selectWeek('previous'));
    await waitFor(() => expect(api.calls(WEEK)).toHaveLength(2));
    expect(api.calls(WEEK)[1]?.query).toEqual({ weekStart: '2026-11-16' });
  });

  it('salva as reflexões e recarrega', async () => {
    api.on(SAVE, { status: 201, data: saved() });
    const review = await open();
    act(() => review.current.setReflection('worked', 'Rotina'));
    act(() => review.current.setReflection('focus', '   '));
    await act(() => review.current.save());
    expect(api.calls(SAVE)[0]?.body).toMatchObject({
      weekStart: '2026-11-23',
      timezone: 'America/Sao_Paulo',
      reflections: { worked: 'Rotina', focus: null },
    });
    await waitFor(() => expect(api.calls(WEEK)).toHaveLength(2));
  });

  it('texto alterado depois de uma falha vai com chave nova; o mesmo texto repete a chave', async () => {
    api.on(SAVE, offline);
    const review = await open();
    act(() => review.current.setReflection('worked', 'Primeira versão'));
    await act(() => review.current.save());
    expect(review.current.message).toContain('Sem conexão');
    await act(() => review.current.save());
    act(() => review.current.setReflection('worked', 'Segunda versão'));
    await act(() => review.current.save());

    const keys = api.calls(SAVE).map((call) => call.headers['idempotency-key']);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('conflito de versão explica o que fazer', async () => {
    api.on(WEEK, { data: { snapshot: {}, saved: saved() } });
    api.on('PATCH /intelligence/reviews/saved/r1', failure(409, 'CONFLICT', 'Versão divergente.'));
    const review = await open();
    await act(() => review.current.update());
    expect(review.current.message).toBe(
      'A revisão foi alterada em outra sessão. Recarregue antes de atualizar.',
    );
    expect(api.calls('PATCH /intelligence/reviews/saved/r1')[0]?.headers['if-match']).toBe('1');
  });
});
