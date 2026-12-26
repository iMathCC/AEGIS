import { validationError } from '@personal-os/domain';
import {
  decisionAlertMutationSchema,
  decisionAlertsQuerySchema,
  decisionListQuerySchema,
  decisionReviewQuerySchema,
  performanceQuerySchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  parseQuery,
  ifMatchVersion,
  idempotentResponse,
  type AppContext,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody as parseBodyRequest } from '../auth/http';
import {
  getAlerts,
  getCatalog,
  getCrossDomain,
  getLifeDashboard,
  getNextActions,
  getPerformanceDashboard,
  getPerformanceReview,
  getRecommendations,
  setAlertState,
} from './service';

export const decisionRoutes = new Hono<AppEnv>();

decisionRoutes.use('*', authRequired);

function pageMeta(c: AppContext, page: { nextCursor?: string; hasMore: boolean }) {
  return {
    requestId: c.get('requestId'),
    ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    hasMore: page.hasMore,
  };
}

decisionRoutes.get('/life-dashboard', async (c) => {
  return jsonOk(
    c,
    await getLifeDashboard(requestContext(c), parseQuery(c, decisionListQuerySchema)),
  );
});

decisionRoutes.get('/cross-domain', async (c) => {
  const query = parseQuery(c, decisionListQuerySchema);
  const page = await getCrossDomain(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: { ...pageMeta(c, page), catalog: page.catalog },
  });
});

decisionRoutes.get('/catalog', async (c) => {
  parseQuery(c, decisionListQuerySchema);
  return c.json({
    data: getCatalog(),
    meta: { requestId: c.get('requestId') },
  });
});

decisionRoutes.get('/alerts', async (c) => {
  const page = await getAlerts(requestContext(c), parseQuery(c, decisionAlertsQuerySchema));
  return c.json({ data: page.items, meta: pageMeta(c, page) });
});

decisionRoutes.get('/recommendations', async (c) => {
  const page = await getRecommendations(requestContext(c), parseQuery(c, decisionListQuerySchema));
  return c.json({ data: page.items, meta: pageMeta(c, page) });
});

decisionRoutes.get('/next-actions', async (c) => {
  const page = await getNextActions(requestContext(c), parseQuery(c, decisionListQuerySchema));
  return c.json({ data: page.items, meta: pageMeta(c, page) });
});

decisionRoutes.get('/performance-review', async (c) => {
  return jsonOk(
    c,
    await getPerformanceReview(requestContext(c), parseQuery(c, decisionReviewQuerySchema)),
  );
});

decisionRoutes.get('/performance', async (c) => {
  return jsonOk(
    c,
    await getPerformanceDashboard(requestContext(c), parseQuery(c, performanceQuerySchema)),
  );
});

async function mutateState(c: AppContext, target: 'acknowledged' | 'dismissed'): Promise<Response> {
  const input = parseBodyRequest(c, decisionAlertMutationSchema);
  const headerVersion = ifMatchVersion(c);
  if (headerVersion !== undefined && headerVersion !== input.version) {
    throw validationError('If-Match e version devem coincidir.');
  }
  const alertId = c.req.param('id') ?? '';
  return idempotentResponse(
    c,
    await setAlertState(requestContext(c), mutating(c), alertId, target, input.version),
  );
}

decisionRoutes.post('/alerts/:id/acknowledge', async (c) => mutateState(c, 'acknowledged'));
decisionRoutes.post('/alerts/:id/dismiss', async (c) => mutateState(c, 'dismissed'));
