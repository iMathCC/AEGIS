import { systemClock, unauthenticated, validationError } from '@personal-os/domain';
import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../env';
import type { IdempotentResult } from '../modules/operations/idempotency';

export type AppContext = Context<AppEnv>;

/** Dados da requisição que toda mutação idempotente precisa registrar. */
export interface MutatingRequest {
  clientKey: string;
  method: string;
  path: string;
  query: string;
  rawBody: string;
}

/** Contexto dos serviços. Sem sessão, falha fechado, mesmo que a rota esqueça o middleware. */
export function requestContext(c: AppContext) {
  const session = c.get('session');
  if (session === null) throw unauthenticated();
  return {
    db: c.get('db'),
    requestId: c.get('requestId'),
    subject: session.userId,
    ipHash: c.get('ipHash') ?? null,
    now: systemClock.now().toISOString(),
    timezone: c.get('userTimezone'),
  };
}

/**
 * Criações exigem `Idempotency-Key`. Nas demais mutações o cliente envia
 * `If-Match`; a chave é derivada de método + entidade + versão para manter
 * `executeIdempotent` sem exigir um cabeçalho extra (`fallbackKey`).
 */
export function mutating(c: AppContext, fallbackKey = ''): MutatingRequest {
  const url = new URL(c.req.raw.url);
  return {
    clientKey: c.req.header('Idempotency-Key') ?? fallbackKey,
    method: c.req.method,
    path: url.pathname,
    query: url.search,
    rawBody: c.get('rawBody') ?? '',
  };
}

export function parseQuery<S extends z.ZodType>(c: AppContext, schema: S): z.infer<S> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw validationError('Parâmetros de consulta inválidos.');
  return parsed.data;
}

export function ifMatchVersion(c: AppContext): number | undefined {
  const raw = c.req.header('If-Match');
  if (raw === undefined) return undefined;
  const match = /^(?:W\/)?"?(\d+)"?$/.exec(raw.trim());
  if (match === null) throw validationError('If-Match inválido.');
  return Number(match[1]);
}

export function envelope<T>(requestId: string, data: T): string {
  return JSON.stringify({ data, meta: { requestId } });
}

/**
 * O corpo gravado é devolvido byte a byte. Re-serializar alteraria o envelope
 * original e quebraria a promessa de recuperação exata da operação.
 */
export function idempotentResponse(c: AppContext, result: IdempotentResult): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Request-Id': c.get('requestId'),
    'Cache-Control': 'no-store',
  };
  if (result.replayed) headers['Idempotent-Replayed'] = 'true';
  return new Response(result.bodyJson, { status: result.status, headers });
}
