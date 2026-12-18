import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { performanceApi, setCsrfToken, subscribeToUnauthorized } from '@/lib/api';
import { dashboard, PERIOD } from './performance-fixtures';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function envelope(data: unknown) {
  return { data, meta: { requestId: 'test' } };
}

beforeEach(() => {
  setCsrfToken('csrf');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

describe('cliente HTTP do painel de desempenho', () => {
  it('monta a leitura com filtros explícitos e usa somente a rota da API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, envelope(dashboard)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await performanceApi.dashboard({
      comparison: 'month',
      from: PERIOD.from,
      to: PERIOD.to,
      reviewKind: 'monthly',
    });

    expect(result.snapshot?.id).toBe(dashboard.snapshot?.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `/api/v1/intelligence/performance?comparison=month&from=${PERIOD.from}&to=${PERIOD.to}&reviewKind=monthly`,
    );
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>).Accept).toBe('application/json');
  });

  it('propaga abortamento e erro sem calcular valores no cliente', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      init.signal?.addEventListener('abort', () => undefined);
      controller.abort();
      return Promise.reject(new DOMException('Abortada', 'AbortError'));
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(performanceApi.dashboard({}, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('notifica o canal de sessão em respostas 401', async () => {
    const notify = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Sessão inválida.' } }),
        ),
    );
    const stop = subscribeToUnauthorized(notify);
    await expect(performanceApi.dashboard()).rejects.toMatchObject({ status: 401 });
    expect(notify).toHaveBeenCalledTimes(1);
    stop();
  });
});
