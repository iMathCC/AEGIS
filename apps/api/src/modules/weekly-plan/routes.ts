import { validationError } from '@personal-os/domain';
import { saveWeeklyPlanRequestSchema, weeklyPlanQuerySchema } from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  ifMatchVersion,
  idempotentResponse,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody } from '../auth/http';
import { getWeeklyPlan, saveWeeklyPlan } from './service';

export const weeklyPlanRoutes = new Hono<AppEnv>();
weeklyPlanRoutes.use('*', authRequired);

weeklyPlanRoutes.get('/', async (c) => {
  const parsed = weeklyPlanQuerySchema.safeParse(c.req.query());
  if (!parsed.success) throw validationError('Parâmetros de consulta inválidos.');
  return jsonOk(c, await getWeeklyPlan(requestContext(c), parsed.data.weekStart));
});

weeklyPlanRoutes.put('/', async (c) => {
  const input = parseBody(c, saveWeeklyPlanRequestSchema);
  return idempotentResponse(
    c,
    await saveWeeklyPlan(requestContext(c), mutating(c), input, ifMatchVersion(c)),
  );
});
