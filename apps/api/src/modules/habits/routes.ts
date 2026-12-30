import { validationError } from '@personal-os/domain';
import {
  createHabitRequestSchema,
  habitLogParamsSchema,
  habitsMonthQuerySchema,
  saveHabitLogRequestSchema,
  updateHabitRequestSchema,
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
import { createHabit, getHabitsMonth, getHabitsToday, saveHabitLog, updateHabit } from './service';

export const habitRoutes = new Hono<AppEnv>();
habitRoutes.use('*', authRequired);

habitRoutes.get('/', async (c) => {
  const { month } = parseQuery(c, habitsMonthQuerySchema);
  return jsonOk(c, await getHabitsMonth(requestContext(c), month));
});

habitRoutes.get('/today', async (c) => jsonOk(c, await getHabitsToday(requestContext(c))));

habitRoutes.post('/', async (c) => {
  const input = parseBody(c, createHabitRequestSchema);
  return idempotentResponse(c, await createHabit(requestContext(c), mutating(c), input));
});

habitRoutes.patch('/:id', async (c) => {
  const input = parseBody(c, updateHabitRequestSchema);
  return idempotentResponse(
    c,
    await updateHabit(requestContext(c), mutating(c), c.req.param('id'), input, ifMatchVersion(c)),
  );
});

habitRoutes.put('/:id/logs/:date', async (c) => {
  const params = habitLogParamsSchema.safeParse(c.req.param());
  if (!params.success) throw validationError('Hábito ou data inválidos.');
  const input = parseBody(c, saveHabitLogRequestSchema);
  return idempotentResponse(
    c,
    await saveHabitLog(
      requestContext(c),
      mutating(c),
      params.data.id,
      params.data.date,
      input.state,
      ifMatchVersion(c),
    ),
  );
});
