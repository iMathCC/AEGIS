import { systemClock, unauthenticated, validationError } from '@personal-os/domain';
import { financeBudgetsQuerySchema, saveFinanceBudgetRequestSchema } from '@personal-os/shared';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../env';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody } from '../auth/http';
import type { IdempotentResult } from '../operations/idempotency';
import {
  getFinanceBudgets,
  saveFinanceBudget,
  type FinanceBudgetContext,
  type MutatingRequest,
} from './service';

type AppContext = Context<AppEnv>;

export const financeBudgetRoutes = new Hono<AppEnv>();
financeBudgetRoutes.use('*', authRequired);

function context(c: AppContext): FinanceBudgetContext {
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

function mutating(c: AppContext): MutatingRequest {
  const url = new URL(c.req.raw.url);
  return {
    clientKey: c.req.header('Idempotency-Key') ?? '',
    method: c.req.method,
    path: url.pathname,
    query: url.search,
    rawBody: c.get('rawBody') ?? '',
  };
}

function ifMatchVersion(c: AppContext): number | undefined {
  const raw = c.req.header('If-Match');
  if (raw === undefined) return undefined;
  const match = /^(?:W\/)?"?(\d+)"?$/.exec(raw.trim());
  if (match === null) throw validationError('If-Match inválido.');
  return Number(match[1]);
}

function idempotentResponse(c: AppContext, result: IdempotentResult): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Request-Id': c.get('requestId'),
    'Cache-Control': 'no-store',
  };
  if (result.replayed) headers['Idempotent-Replayed'] = 'true';
  return new Response(result.bodyJson, { status: result.status, headers });
}

financeBudgetRoutes.get('/', async (c) => {
  const parsed = financeBudgetsQuerySchema.safeParse(c.req.query());
  if (!parsed.success) throw validationError('Parâmetros de consulta inválidos.');
  return jsonOk(c, await getFinanceBudgets(context(c), parsed.data.month));
});

financeBudgetRoutes.put('/:categoryId', async (c) => {
  const input = parseBody(c, saveFinanceBudgetRequestSchema);
  return idempotentResponse(
    c,
    await saveFinanceBudget(
      context(c),
      mutating(c),
      c.req.param('categoryId'),
      input,
      ifMatchVersion(c),
    ),
  );
});
