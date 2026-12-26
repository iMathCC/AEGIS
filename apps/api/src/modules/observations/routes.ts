import {
  correctPersonalObservationRequestSchema,
  createPersonalObservationRequestSchema,
  listPersonalObservationsQuerySchema,
  observationSummaryQuerySchema,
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
  correctObservation,
  createObservation,
  getObservation,
  getObservationSummary,
  listObservations,
} from './service';

export const observationsRoutes = new Hono<AppEnv>();
observationsRoutes.use('*', authRequired);

observationsRoutes.get('/', async (c) => {
  const query = parseQuery(c, listPersonalObservationsQuerySchema);
  const page = await listObservations(requestContext(c), query);
  return c.json(
    {
      data: page.items,
      meta: {
        requestId: c.get('requestId'),
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
        hasMore: page.hasMore,
        truncated: page.truncated,
      },
    },
    200,
  );
});

observationsRoutes.post('/', async (c) => {
  const input = parseBodyRequest(c, createPersonalObservationRequestSchema);
  return idempotentResponse(c, await createObservation(requestContext(c), mutating(c), input));
});

observationsRoutes.get('/summary', async (c) => {
  const query = parseQuery(c, observationSummaryQuerySchema);
  return jsonOk(c, await getObservationSummary(requestContext(c), query));
});

observationsRoutes.get('/:id', async (c) => {
  return jsonOk(c, await getObservation(requestContext(c), c.req.param('id')));
});

observationsRoutes.post('/:id/correct', async (c) => {
  const input = parseBodyRequest(c, correctPersonalObservationRequestSchema);
  return idempotentResponse(
    c,
    await correctObservation(
      requestContext(c),
      mutating(c),
      c.req.param('id'),
      input,
      ifMatchVersion(c),
    ),
  );
});
