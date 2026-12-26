import {
  completeTaskBodySchema,
  createTaskBodySchema,
  listTasksQuerySchema,
  setTaskDependenciesBodySchema,
  updateTaskBodySchema,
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
  completeTask,
  createTask,
  deleteTask,
  getTaskDetail,
  listTasks,
  setTaskDependencies,
  updateTask,
} from './service';

export const tasksRoutes = new Hono<AppEnv>();

tasksRoutes.use('*', authRequired);

tasksRoutes.get('/', async (c) => {
  const query = parseQuery(c, listTasksQuerySchema);
  const page = await listTasks(requestContext(c), query);
  return c.json({
    data: page.items,
    meta: {
      requestId: c.get('requestId'),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
      hasMore: page.hasMore,
    },
  });
});

tasksRoutes.post('/', async (c) => {
  const input = parseBodyRequest(c, createTaskBodySchema);
  return idempotentResponse(c, await createTask(requestContext(c), mutating(c), input));
});

tasksRoutes.get('/:id', async (c) => {
  return jsonOk(c, await getTaskDetail(requestContext(c), c.req.param('id')));
});

tasksRoutes.patch('/:id', async (c) => {
  const input = parseBodyRequest(c, updateTaskBodySchema);
  const id = c.req.param('id');
  const result = await updateTask(
    requestContext(c),
    mutating(c, `PATCH:task:${id}:${input.version}`),
    id,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

tasksRoutes.post('/:id/complete', async (c) => {
  const input = parseBodyRequest(c, completeTaskBodySchema);
  const id = c.req.param('id');
  const result = await completeTask(
    requestContext(c),
    mutating(c, `POST:task-complete:${id}:${input.version}`),
    id,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

tasksRoutes.put('/:id/dependencies', async (c) => {
  const input = parseBodyRequest(c, setTaskDependenciesBodySchema);
  const id = c.req.param('id');
  const result = await setTaskDependencies(
    requestContext(c),
    mutating(c, `PUT:task-dependencies:${id}:${input.version}`),
    id,
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

tasksRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const version = ifMatchVersion(c);
  const result = await deleteTask(
    requestContext(c),
    mutating(c, `DELETE:task:${id}:${version ?? ''}`),
    id,
    version,
  );
  return idempotentResponse(c, result);
});
