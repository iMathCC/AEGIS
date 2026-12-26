import { executionQuerySchema, timelineQuerySchema } from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { requestContext, parseQuery } from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk } from '../auth/http';
import { getExecutionDashboard, getTimeline } from './service';

export const executionRoutes = new Hono<AppEnv>();

executionRoutes.use('*', authRequired);

executionRoutes.get('/dashboard', async (c) => {
  const query = parseQuery(c, executionQuerySchema);
  return jsonOk(c, await getExecutionDashboard(requestContext(c), query));
});

executionRoutes.get('/timeline', async (c) => {
  const query = parseQuery(c, timelineQuerySchema);
  const page = await getTimeline(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});
