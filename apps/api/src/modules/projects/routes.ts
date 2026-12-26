import {
  createProjectBodySchema,
  createProjectMilestoneBodySchema,
  listProjectsQuerySchema,
  setProjectGoalsBodySchema,
  updateProjectBodySchema,
  updateProjectMilestoneBodySchema,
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
  createProject,
  createProjectMilestone,
  deleteProject,
  getProjectDetail,
  listProjects,
  setProjectGoals,
  updateProject,
  updateProjectMilestone,
} from './service';

export const projectsRoutes = new Hono<AppEnv>();

projectsRoutes.use('*', authRequired);

projectsRoutes.get('/', async (c) => {
  const query = parseQuery(c, listProjectsQuerySchema);
  const page = await listProjects(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});

projectsRoutes.post('/', async (c) => {
  const input = parseBodyRequest(c, createProjectBodySchema);
  return idempotentResponse(c, await createProject(requestContext(c), mutating(c), input));
});

projectsRoutes.get('/:id', async (c) => {
  return jsonOk(c, await getProjectDetail(requestContext(c), c.req.param('id')));
});

projectsRoutes.patch('/:id', async (c) => {
  const input = parseBodyRequest(c, updateProjectBodySchema);
  const id = c.req.param('id');
  const result = await updateProject(
    requestContext(c),
    mutating(c, `PATCH:project:${id}:${input.version}`),
    id,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

projectsRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const version = ifMatchVersion(c);
  const result = await deleteProject(
    requestContext(c),
    mutating(c, `DELETE:project:${id}:${version ?? ''}`),
    id,
    version,
  );
  return idempotentResponse(c, result);
});

projectsRoutes.put('/:id/goals', async (c) => {
  const input = parseBodyRequest(c, setProjectGoalsBodySchema);
  const id = c.req.param('id');
  const result = await setProjectGoals(
    requestContext(c),
    mutating(c, `PUT:project-goals:${id}:${input.version}`),
    id,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

projectsRoutes.post('/:id/milestones', async (c) => {
  const input = parseBodyRequest(c, createProjectMilestoneBodySchema);
  const id = c.req.param('id');
  const result = await createProjectMilestone(
    requestContext(c),
    mutating(c, `POST:project-milestone:${id}:${input.version}`),
    id,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

projectsRoutes.patch('/:id/milestones/:milestoneId', async (c) => {
  const input = parseBodyRequest(c, updateProjectMilestoneBodySchema);
  const id = c.req.param('id');
  const milestoneId = c.req.param('milestoneId');
  const result = await updateProjectMilestone(
    requestContext(c),
    mutating(c, `PATCH:project-milestone:${milestoneId}:${input.version}`),
    id,
    milestoneId,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});
