import {
  createLifeGoalRequestSchema,
  createMilestoneRequestSchema,
  goalDashboardQuerySchema,
  goalListQuerySchema,
  updateGoalProgressRequestSchema,
  updateGoalRequestSchema,
  updateMilestoneRequestSchema,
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
  archiveGoal,
  completeGoal,
  createGoal,
  createMilestone,
  getGoalDetail,
  getGoalsDashboard,
  listAreas,
  listGoals,
  reopenGoal,
  updateGoal,
  updateGoalProgress,
  updateMilestone,
} from './service';

export const goalsRoutes = new Hono<AppEnv>();

goalsRoutes.use('*', authRequired);

goalsRoutes.get('/areas', async (c) => {
  return jsonOk(c, await listAreas(requestContext(c)));
});

goalsRoutes.get('/dashboard', async (c) => {
  const query = parseQuery(c, goalDashboardQuerySchema);
  return jsonOk(c, await getGoalsDashboard(requestContext(c), query));
});

goalsRoutes.get('/', async (c) => {
  const query = parseQuery(c, goalListQuerySchema);
  const page = await listGoals(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
      truncated: page.truncated,
    },
  });
});

goalsRoutes.post('/', async (c) => {
  const input = parseBodyRequest(c, createLifeGoalRequestSchema);
  return idempotentResponse(c, await createGoal(requestContext(c), mutating(c), input));
});

goalsRoutes.get('/:id', async (c) => {
  return jsonOk(c, await getGoalDetail(requestContext(c), c.req.param('id')));
});

goalsRoutes.patch('/:id', async (c) => {
  const input = parseBodyRequest(c, updateGoalRequestSchema);
  const result = await updateGoal(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

goalsRoutes.post('/:id/complete', async (c) => {
  const result = await completeGoal(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

goalsRoutes.post('/:id/reopen', async (c) => {
  const result = await reopenGoal(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

goalsRoutes.post('/:id/archive', async (c) => {
  const result = await archiveGoal(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

goalsRoutes.post('/:id/progress', async (c) => {
  const input = parseBodyRequest(c, updateGoalProgressRequestSchema);
  const result = await updateGoalProgress(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

goalsRoutes.post('/:id/milestones', async (c) => {
  const input = parseBodyRequest(c, createMilestoneRequestSchema);
  return idempotentResponse(
    c,
    await createMilestone(requestContext(c), mutating(c), c.req.param('id'), input),
  );
});

goalsRoutes.patch('/:id/milestones/:milestoneId', async (c) => {
  const input = parseBodyRequest(c, updateMilestoneRequestSchema);
  const result = await updateMilestone(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    c.req.param('milestoneId'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});
