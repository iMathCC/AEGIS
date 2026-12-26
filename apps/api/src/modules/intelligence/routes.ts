import {
  createWeeklyReviewRequestSchema,
  intelligenceQuerySchema,
  intelligenceTimelineQuerySchema,
  updateWeeklyReviewRequestSchema,
  weeklyReviewListQuerySchema,
  weeklyReviewQuerySchema,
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
  getDashboard,
  getIntelligenceTimeline,
  getSavedReview,
  getWeeklyReview,
  listSavedReviews,
  saveWeeklyReview,
  updateWeeklyReview,
} from './service';

export const intelligenceRoutes = new Hono<AppEnv>();

intelligenceRoutes.use('*', authRequired);

intelligenceRoutes.get('/dashboard', async (c) => {
  const query = parseQuery(c, intelligenceQuerySchema);
  return jsonOk(c, await getDashboard(requestContext(c), query));
});

intelligenceRoutes.get('/timeline', async (c) => {
  const query = parseQuery(c, intelligenceTimelineQuerySchema);
  const page = await getIntelligenceTimeline(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});

intelligenceRoutes.get('/reviews', async (c) => {
  const query = parseQuery(c, weeklyReviewQuerySchema);
  return jsonOk(c, await getWeeklyReview(requestContext(c), query.weekStart));
});

intelligenceRoutes.post('/reviews', async (c) => {
  const input = parseBodyRequest(c, createWeeklyReviewRequestSchema);
  return idempotentResponse(c, await saveWeeklyReview(requestContext(c), mutating(c), input));
});

intelligenceRoutes.get('/reviews/saved', async (c) => {
  const query = parseQuery(c, weeklyReviewListQuerySchema);
  const page = await listSavedReviews(requestContext(c), query.limit, query.cursor);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});

intelligenceRoutes.get('/reviews/saved/:id', async (c) => {
  return jsonOk(c, await getSavedReview(requestContext(c), c.req.param('id')));
});

intelligenceRoutes.patch('/reviews/saved/:id', async (c) => {
  const input = parseBodyRequest(c, updateWeeklyReviewRequestSchema);
  const result = await updateWeeklyReview(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});
