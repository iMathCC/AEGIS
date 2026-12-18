import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecisionAlertStateResultDto } from '@personal-os/shared';
import { decisionApi, setCsrfToken, subscribeToUnauthorized } from '@/lib/api';
import { alert, catalog, dashboard, PERIOD, review } from './decision-fixtures';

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

describe('cliente HTTP da camada de decisão', () => {
  it('monta as consultas de leitura com filtros e paginação explícitos', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, envelope(dashboard)))
      .mockResolvedValueOnce(
        jsonResponse(200, envelope([], { requestId: 'test', hasMore: false, catalog })),
      )
      .mockResolvedValueOnce(jsonResponse(200, envelope(catalog)))
      .mockResolvedValueOnce(
        jsonResponse(200, envelope([alert], { requestId: 'test', hasMore: false })),
      )
      .mockResolvedValueOnce(jsonResponse(200, envelope([], { requestId: 'test', hasMore: false })))
      .mockResolvedValueOnce(jsonResponse(200, envelope([], { requestId: 'test', hasMore: false })))
      .mockResolvedValueOnce(jsonResponse(200, envelope(review)));
    vi.stubGlobal('fetch', fetchMock);

    const life = await decisionApi.lifeDashboard({
      comparison: 'week',
      from: PERIOD.from,
      to: PERIOD.to,
    });
    const cross = await decisionApi.crossDomain({ limit: 20 });
    const catalogResult = await decisionApi.catalog({ limit: 20 });
    const alerts = await decisionApi.alerts({
      severity: 'attention',
      area: 'finance',
      state: 'open',
      comparison: 'week',
      from: PERIOD.from,
      to: PERIOD.to,
      limit: 25,
    });
    await decisionApi.recommendations({ limit: 10 });
    await decisionApi.nextActions({ limit: 1 });
    const performance = await decisionApi.performanceReview({
      kind: 'weekly',
      comparison: 'month',
    });

    expect(life.date).toBe(dashboard.date);
    expect(cross.catalog).toEqual(catalog);
    expect(catalogResult).toEqual(catalog);
    expect(alerts.items).toEqual([alert]);
    expect(performance.kind).toBe('weekly');
    expect(fetchMock.mock.calls.map((call) => (call as [string])[0])).toEqual([
      `/api/v1/intelligence/life-dashboard?comparison=week&from=${PERIOD.from}&to=${PERIOD.to}`,
      '/api/v1/intelligence/cross-domain?limit=20',
      '/api/v1/intelligence/catalog?limit=20',
      `/api/v1/intelligence/alerts?severity=attention&area=finance&state=open&comparison=week&from=${PERIOD.from}&to=${PERIOD.to}&limit=25`,
      '/api/v1/intelligence/recommendations?limit=10',
      '/api/v1/intelligence/next-actions?limit=1',
      '/api/v1/intelligence/performance-review?kind=weekly&comparison=month',
    ]);
  });

  it('envia versão, Idempotency-Key e If-Match nas transições de estado do alerta', async () => {
    const result: DecisionAlertStateResultDto = {
      alert: { id: alert.id, state: 'acknowledged', version: 4 },
      state: 'acknowledged',
      version: 4,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, envelope(result)))
      .mockResolvedValueOnce(jsonResponse(200, envelope({ ...result, state: 'dismissed' })));
    vi.stubGlobal('fetch', fetchMock);

    const ack = await decisionApi.acknowledgeAlert(alert.id, { version: 3 }, 'key-ack');
    await decisionApi.dismissAlert('alert/1', { version: 4 }, 'key-dismiss');

    expect(ack).toEqual(result);
    const [ackUrl, ackInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const [dismissUrl, dismissInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(ackUrl).toBe(`/api/v1/intelligence/alerts/${alert.id}/acknowledge`);
    expect(dismissUrl).toBe('/api/v1/intelligence/alerts/alert%2F1/dismiss');
    expect(ackInit.method).toBe('POST');
    expect(headersOf(ackInit)['Idempotency-Key']).toBe('key-ack');
    expect(headersOf(ackInit)['If-Match']).toBe('3');
    expect(headersOf(ackInit)['X-CSRF-Token']).toBe('csrf');
    expect(JSON.parse(String(ackInit.body))).toEqual({ version: 3 });
    expect(headersOf(dismissInit)['Idempotency-Key']).toBe('key-dismiss');
    expect(headersOf(dismissInit)['If-Match']).toBe('4');
    expect(JSON.parse(String(dismissInit.body))).toEqual({ version: 4 });
  });

  it('encerra a sessão somente em 401 das rotas protegidas de decisão', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'expirada' } }),
        ),
    );

    await expect(decisionApi.lifeDashboard()).rejects.toMatchObject({ status: 401 });
    await expect(decisionApi.alerts()).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    await expect(decisionApi.catalog()).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
