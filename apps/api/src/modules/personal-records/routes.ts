import { validationError } from '@personal-os/domain';
import {
  personalRecordParamsSchema,
  personalRecordsQuerySchema,
  savePersonalRecordRequestSchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  ifMatchVersion,
  idempotentResponse,
  type AppContext,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody } from '../auth/http';
import { archivePersonalRecord, listPersonalRecords, savePersonalRecord } from './service';

export const personalRecordRoutes = new Hono<AppEnv>();
personalRecordRoutes.use('*', authRequired);

function params(c: AppContext) {
  const parsed = personalRecordParamsSchema.safeParse({
    kind: c.req.param('kind'),
    key: c.req.param('key'),
  });
  if (!parsed.success) throw validationError('Parâmetros inválidos.');
  return parsed.data;
}

personalRecordRoutes.get('/', async (c) => {
  const parsed = personalRecordsQuerySchema.safeParse(c.req.query());
  if (!parsed.success) throw validationError('Parâmetros de consulta inválidos.');
  return jsonOk(c, await listPersonalRecords(requestContext(c), parsed.data.kind));
});

personalRecordRoutes.put('/:kind/:key', async (c) => {
  const { kind, key } = params(c);
  const input = parseBody(c, savePersonalRecordRequestSchema);
  return idempotentResponse(
    c,
    await savePersonalRecord(
      requestContext(c),
      mutating(c),
      kind,
      key,
      input.data,
      ifMatchVersion(c),
    ),
  );
});

personalRecordRoutes.delete('/:kind/:key', async (c) => {
  const { kind, key } = params(c);
  return idempotentResponse(
    c,
    await archivePersonalRecord(requestContext(c), mutating(c), kind, key, ifMatchVersion(c)),
  );
});
