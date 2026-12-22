import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  authApi,
  clearPrivateCaches,
  setCsrfToken,
  subscribeToUnauthorized,
  tasksApi,
} from '@/lib/api';

interface Call {
  url: string;
  init: RequestInit;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let calls: Call[];
let respond: (call: Call) => Response;

beforeEach(() => {
  calls = [];
  setCsrfToken(null);
  respond = (call) =>
    call.url.endsWith('/auth/csrf')
      ? json({ data: { csrfToken: 'csrf-1' }, meta: {} })
      : json({ data: [], meta: { hasMore: false } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const call = { url, init };
    calls.push(call);
    return respond(call);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const header = (call: Call | undefined, name: string): string | undefined =>
  (call?.init.headers as Record<string, string> | undefined)?.[name];

describe('cliente HTTP: requisições', () => {
  it('leituras enviam cookies, não enviam CSRF e usam o prefixo /api/v1', async () => {
    await tasksApi.list({});
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.startsWith('/api/v1/tasks')).toBe(true);
    expect(calls[0]?.init.credentials).toBe('include');
    expect(calls[0]?.init.method).toBe('GET');
    expect(header(calls[0], 'X-CSRF-Token')).toBeUndefined();
  });

  it('mutações buscam o CSRF uma vez, enviam no cabeçalho e reutilizam o token', async () => {
    respond = (call) =>
      call.url.endsWith('/auth/csrf')
        ? json({ data: { csrfToken: 'csrf-1' }, meta: {} })
        : json({ data: { id: 'x' }, meta: {} });
    await authApi.setupOptions('token-de-setup');
    await authApi.setupOptions('token-de-setup');
    const csrfCalls = calls.filter((call) => call.url.endsWith('/auth/csrf'));
    expect(csrfCalls).toHaveLength(1);
    const mutations = calls.filter((call) => call.init.method === 'POST');
    expect(mutations).toHaveLength(2);
    for (const mutation of mutations) {
      expect(header(mutation, 'X-CSRF-Token')).toBe('csrf-1');
      expect(header(mutation, 'X-Setup-Token')).toBe('token-de-setup');
      expect(mutation.init.credentials).toBe('include');
    }
  });

  it('encerrar caches privados descarta o token CSRF em memória', async () => {
    respond = (call) =>
      call.url.endsWith('/auth/csrf')
        ? json({ data: { csrfToken: 'csrf-1' }, meta: {} })
        : json({ data: {}, meta: {} });
    await authApi.setupOptions('t');
    await clearPrivateCaches();
    await authApi.setupOptions('t');
    expect(calls.filter((call) => call.url.endsWith('/auth/csrf'))).toHaveLength(2);
  });

  it('paginação preserva cursor e sinaliza truncamento', async () => {
    respond = () =>
      json({ data: [{ id: 'a' }], meta: { hasMore: true, nextCursor: 'c1', truncated: true } });
    const page = await tasksApi.list({});
    expect(page).toEqual({
      items: [{ id: 'a' }],
      hasMore: true,
      nextCursor: 'c1',
      truncated: true,
    });
  });
});

describe('cliente HTTP: erros e sessão', () => {
  it('mapeia o corpo de erro para ApiError e tolera corpo que não é JSON', async () => {
    respond = () => json({ error: { code: 'CONFLICT', message: 'Versão desatualizada.' } }, 409);
    await expect(tasksApi.list({})).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'Versão desatualizada.',
    });
    respond = () => new Response('<html>erro</html>', { status: 502 });
    const error = await tasksApi.list({}).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: 'UNKNOWN' });
  });

  it('401 em rota protegida avisa a sessão; em fluxo público de login não', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    respond = () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
    await expect(tasksApi.list({})).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalledTimes(1);

    respond = (call) =>
      call.url.endsWith('/auth/csrf')
        ? json({ data: { csrfToken: 'csrf-1' }, meta: {} })
        : json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
    await expect(authApi.loginOptions()).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('403 e 500 em rota protegida não encerram a sessão local', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    for (const status of [403, 500]) {
      respond = () => json({ error: { code: 'X', message: 'x' } }, status);
      await expect(tasksApi.list({})).rejects.toBeInstanceOf(ApiError);
    }
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('cancelar o ouvinte impede novos avisos', async () => {
    const listener = vi.fn();
    subscribeToUnauthorized(listener)();
    respond = () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
    await tasksApi.list({}).catch(() => undefined);
    expect(listener).not.toHaveBeenCalled();
  });
});
