import { validationError } from '@personal-os/domain';
import {
  adaptationDashboardQuerySchema,
  adaptationDecisionRequestSchema,
  adaptationHistoryQuerySchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  parseQuery,
  ifMatchVersion,
  idempotentResponse,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody as parseBodyRequest } from '../auth/http';
import {
  getAdaptationDashboard,
  getAdaptationHistory,
  getAdaptationProposals,
  getAdaptationScenarios,
  recordAdaptationDecision,
} from './service';

export const adaptationRoutes = new Hono<AppEnv>();

adaptationRoutes.use('*', authRequired);

adaptationRoutes.get('/dashboard', async (c) => {
  return jsonOk(
    c,
    await getAdaptationDashboard(requestContext(c), parseQuery(c, adaptationDashboardQuerySchema)),
  );
});

adaptationRoutes.get('/proposals', async (c) => {
  return jsonOk(
    c,
    await getAdaptationProposals(requestContext(c), parseQuery(c, adaptationDashboardQuerySchema)),
  );
});

adaptationRoutes.get('/scenarios', async (c) => {
  return jsonOk(
    c,
    await getAdaptationScenarios(requestContext(c), parseQuery(c, adaptationDashboardQuerySchema)),
  );
});

adaptationRoutes.get('/history', async (c) => {
  const query = parseQuery(c, adaptationHistoryQuerySchema);
  const page = await getAdaptationHistory(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});

adaptationRoutes.post('/decisions', async (c) => {
  const input = parseBodyRequest(c, adaptationDecisionRequestSchema);
  const headerVersion = ifMatchVersion(c);
  if (headerVersion !== undefined && headerVersion !== input.version) {
    throw validationError('If-Match e version devem coincidir.');
  }
  return idempotentResponse(
    c,
    await recordAdaptationDecision(requestContext(c), mutating(c), input),
  );
});
