import { validationError } from '@personal-os/domain';
import {
  createEvidenceRequestSchema,
  progressMonthParamSchema,
  progressMonthQuerySchema,
  progressYearQuerySchema,
  saveMonthReviewRequestSchema,
  saveTargetRequestSchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  idempotentResponse,
  ifMatchVersion,
  mutating,
  parseQuery,
  requestContext,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody } from '../auth/http';
import { getProgressMonth, getProgressYear } from './read';
import { archiveEvidence, createEvidence, saveMonthReview, saveTarget } from './write';

export const progressRoutes = new Hono<AppEnv>();
progressRoutes.use('*', authRequired);

progressRoutes.get('/month', async (c) => {
  const { month } = parseQuery(c, progressMonthQuerySchema);
  return jsonOk(c, await getProgressMonth(requestContext(c), month));
});

progressRoutes.get('/year', async (c) => {
  const { year } = parseQuery(c, progressYearQuerySchema);
  return jsonOk(c, await getProgressYear(requestContext(c), year));
});

progressRoutes.put('/targets', async (c) => {
  const input = parseBody(c, saveTargetRequestSchema);
  return idempotentResponse(
    c,
    await saveTarget(requestContext(c), mutating(c), input, ifMatchVersion(c)),
  );
});

progressRoutes.put('/reviews/:month', async (c) => {
  const params = progressMonthParamSchema.safeParse(c.req.param());
  if (!params.success) throw validationError('Mês inválido.');
  const input = parseBody(c, saveMonthReviewRequestSchema);
  return idempotentResponse(
    c,
    await saveMonthReview(
      requestContext(c),
      mutating(c),
      params.data.month,
      input,
      ifMatchVersion(c),
    ),
  );
});

progressRoutes.post('/evidence', async (c) => {
  const input = parseBody(c, createEvidenceRequestSchema);
  return idempotentResponse(c, await createEvidence(requestContext(c), mutating(c), input));
});

progressRoutes.delete('/evidence/:id', async (c) =>
  idempotentResponse(
    c,
    await archiveEvidence(requestContext(c), mutating(c), c.req.param('id'), ifMatchVersion(c)),
  ),
);
