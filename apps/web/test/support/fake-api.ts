import { vi } from 'vitest';

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly query: Record<string, string>;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

interface Reply {
  readonly status?: number;
  readonly data?: unknown;
  readonly meta?: Record<string, unknown>;
  readonly error?: { readonly code: string; readonly message: string };
}

type Handler = Reply | ((call: Call) => Reply | Promise<Reply>);

/**
 * API falsa na fronteira da rede: o cliente HTTP real roda inteiro. Rota sem
 * resposta definida falha o teste, em vez de passar despercebida.
 */
export function fakeApi(initial: Record<string, Handler>) {
  const routes = new Map<string, Handler>(
    Object.entries({ 'GET /auth/csrf': { data: { csrfToken: 't' } }, ...initial }),
  );
  const calls: Call[] = [];
  const unexpected: string[] = [];

  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'https://aegis.test');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = init.method ?? 'GET';
    const call: Call = {
      method,
      path,
      query: Object.fromEntries(url.searchParams),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      headers: Object.fromEntries(new Headers(init.headers)),
    };
    calls.push(call);
    const handler = routes.get(`${method} ${path}`);
    if (handler === undefined) {
      unexpected.push(`${method} ${path}`);
      return Response.json({ error: { code: 'NOT_FOUND', message: 'sem rota' } }, { status: 404 });
    }
    const reply = typeof handler === 'function' ? await handler(call) : handler;
    const status = reply.status ?? (reply.error === undefined ? 200 : 400);
    return Response.json(
      reply.error === undefined
        ? { data: reply.data ?? null, meta: { requestId: 'r', ...reply.meta } }
        : { error: reply.error },
      { status },
    );
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    unexpected,
    on(route: string, handler: Handler) {
      routes.set(route, handler);
    },
    calls: (route: string) => calls.filter((call) => `${call.method} ${call.path}` === route),
  };
}

export const offline = (): never => {
  throw new TypeError('Failed to fetch');
};

export const failure = (status: number, code: string, message = 'Mensagem da API.') => ({
  status,
  error: { code, message },
});
