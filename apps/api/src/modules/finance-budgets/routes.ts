import { validationError } from '@personal-os/domain';
import { financeBudgetsQuerySchema, saveFinanceBudgetRequestSchema } from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  ifMatchVersion,
  idempotentResponse,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody } from '../auth/http';
import { getFinanceBudgets, saveFinanceBudget } from './service';

export const financeBudgetRoutes = new Hono<AppEnv>();
financeBudgetRoutes.use('*', authRequired);

financeBudgetRoutes.get('/', async (c) => {
  const parsed = financeBudgetsQuerySchema.safeParse(c.req.query());
  if (!parsed.success) throw validationError('Parâmetros de consulta inválidos.');
  return jsonOk(c, await getFinanceBudgets(requestContext(c), parsed.data.month));
});

financeBudgetRoutes.put('/:categoryId', async (c) => {
  const input = parseBody(c, saveFinanceBudgetRequestSchema);
  return idempotentResponse(
    c,
    await saveFinanceBudget(
      requestContext(c),
      mutating(c),
      c.req.param('categoryId'),
      input,
      ifMatchVersion(c),
    ),
  );
});
