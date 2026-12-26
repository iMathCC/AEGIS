import {
  createCourseRequestSchema,
  createGoalRequestSchema,
  createStudySessionRequestSchema,
  goalsQuerySchema,
  dashboardStudiesQuerySchema,
  listSessionsQuerySchema,
  seriesQuerySchema,
  supersedeObservationRequestSchema,
} from '@personal-os/shared';

import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  mutating,
  parseQuery,
  ifMatchVersion,
  idempotentResponse,
  requestContext,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody as parseBodyRequest } from '../auth/http';
import {
  createCourse,
  createGoal,
  createStudySession,
  getDashboard,
  getObservationsForSession,
  getSeries,
  getSessionDetail,
  listAllCourses,
  listAreas,
  listGoals,
  listSessions,
  softDeleteSession,
  supersedeObservation,
} from './service';

export const studiesRoutes = new Hono<AppEnv>();

studiesRoutes.use('*', authRequired);

studiesRoutes.get('/areas', async (c) => {
  const data = await listAreas(requestContext(c));
  return jsonOk(c, data);
});

studiesRoutes.get('/courses', async (c) => {
  const data = await listAllCourses(requestContext(c));
  return jsonOk(c, data);
});

studiesRoutes.post('/courses', async (c) => {
  const input = parseBodyRequest(c, createCourseRequestSchema);
  const result = await createCourse(requestContext(c), mutating(c), input);
  return idempotentResponse(c, result);
});

studiesRoutes.get('/goals', async (c) => {
  const query = parseQuery(c, goalsQuerySchema);
  const data = await listGoals(requestContext(c), query);
  return jsonOk(c, data);
});

studiesRoutes.post('/goals', async (c) => {
  const input = parseBodyRequest(c, createGoalRequestSchema);
  const result = await createGoal(requestContext(c), mutating(c), input);
  return idempotentResponse(c, result);
});

studiesRoutes.post('/sessions', async (c) => {
  const input = parseBodyRequest(c, createStudySessionRequestSchema);
  const result = await createStudySession(requestContext(c), mutating(c), input);
  return idempotentResponse(c, result);
});

studiesRoutes.get('/sessions', async (c) => {
  const query = parseQuery(c, listSessionsQuerySchema);
  const page = await listSessions(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});

studiesRoutes.get('/sessions/:id', async (c) => {
  const data = await getSessionDetail(requestContext(c), c.req.param('id'));
  return jsonOk(c, data);
});

studiesRoutes.get('/sessions/:id/observations', async (c) => {
  const data = await getObservationsForSession(requestContext(c), c.req.param('id'));
  return jsonOk(c, data);
});

studiesRoutes.delete('/sessions/:id', async (c) => {
  const result = await softDeleteSession(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

studiesRoutes.post('/observations/:id/supersede', async (c) => {
  const input = parseBodyRequest(c, supersedeObservationRequestSchema);
  const result = await supersedeObservation(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
  );
  return idempotentResponse(c, result);
});

studiesRoutes.get('/series', async (c) => {
  const query = parseQuery(c, seriesQuerySchema);
  const data = await getSeries(requestContext(c), query);
  return jsonOk(c, data);
});

studiesRoutes.get('/dashboard', async (c) => {
  const query = parseQuery(c, dashboardStudiesQuerySchema);
  const data = await getDashboard(requestContext(c), query);
  return jsonOk(c, data);
});
