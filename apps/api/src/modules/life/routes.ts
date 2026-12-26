import {
  lifeEmptyQuerySchema,
  lifeHistoryQuerySchema,
  lifeImportCommitRequestSchema,
  lifeImportPreviewRequestSchema,
  lifePeriodQuerySchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  parseQuery,
  ifMatchVersion,
  idempotentResponse,
  type AppContext,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody as parseBodyRequest } from '../auth/http';
import { LIFE_ADAPTERS } from './adapters';
import {
  commitImport,
  archiveRecord,
  correctRecord,
  createRecord,
  getDashboard,
  getFinanceSummary,
  getHealthSummary,
  getIntegration,
  getReadingSummary,
  getTimeSummary,
  getTrainingSummary,
  listHistory,
  listImports,
  listRecords,
  previewImport,
  type RecordPage,
} from './service';

export const lifeRoutes = new Hono<AppEnv>();

lifeRoutes.use('*', authRequired);

function jsonPage(c: AppContext, page: RecordPage) {
  return c.json(
    {
      data: page.items,
      meta: {
        requestId: c.get('requestId'),
        ...(page.nextCursor === null ? {} : { nextCursor: page.nextCursor }),
        hasMore: page.nextCursor !== null,
        truncated: page.truncated,
      },
    },
    200,
  );
}

/* --------------------------------------------------------------- Painel */

lifeRoutes.get('/dashboard', async (c) => {
  const query = parseQuery(c, lifePeriodQuerySchema);
  return jsonOk(c, await getDashboard(requestContext(c), query));
});

lifeRoutes.get('/integration', async (c) => {
  const query = parseQuery(c, lifePeriodQuerySchema);
  return jsonOk(c, await getIntegration(requestContext(c), query));
});

/* ---------------------------------------------------------- Importação */

lifeRoutes.get('/imports', async (c) => {
  const query = parseQuery(c, lifeHistoryQuerySchema);
  return jsonOk(c, await listImports(requestContext(c), query.limit ?? 50));
});

lifeRoutes.post('/imports/preview', async (c) => {
  parseQuery(c, lifeEmptyQuerySchema);
  const input = parseBodyRequest(c, lifeImportPreviewRequestSchema);
  return jsonOk(c, await previewImport(requestContext(c), input));
});

lifeRoutes.post('/imports', async (c) => {
  parseQuery(c, lifeEmptyQuerySchema);
  const input = parseBodyRequest(c, lifeImportCommitRequestSchema);
  return idempotentResponse(c, await commitImport(requestContext(c), mutating(c), input));
});

/* ---------------------------------------------------------- Indicadores */

const summaries = [
  { path: 'finance/summary', handler: getFinanceSummary },
  { path: 'health/summary', handler: getHealthSummary },
  { path: 'training/summary', handler: getTrainingSummary },
  { path: 'reading/summary', handler: getReadingSummary },
  { path: 'time/summary', handler: getTimeSummary },
] as const;

for (const summary of summaries) {
  lifeRoutes.get(`/${summary.path}`, async (c) => {
    const query = parseQuery(c, lifePeriodQuerySchema);
    return jsonOk(c, await summary.handler(requestContext(c), query));
  });
}

/* ------------------------------------------------------------- Registros */

for (const adapter of LIFE_ADAPTERS) {
  lifeRoutes.get(`/${adapter.path}`, async (c) => {
    const query = parseQuery(c, lifePeriodQuerySchema);
    return jsonPage(c, await listRecords(requestContext(c), adapter.domain, query));
  });

  lifeRoutes.get(`/${adapter.path}/history`, async (c) => {
    const query = parseQuery(c, lifeHistoryQuerySchema);
    return jsonPage(
      c,
      await listHistory(requestContext(c), adapter.domain, query.limit ?? 50, query.cursor),
    );
  });

  lifeRoutes.post(`/${adapter.path}`, async (c) => {
    parseQuery(c, lifeEmptyQuerySchema);
    const input = parseBodyRequest(c, adapter.createSchema);
    return idempotentResponse(
      c,
      await createRecord(requestContext(c), mutating(c), adapter.domain, input),
    );
  });

  lifeRoutes.patch(`/${adapter.path}/:id`, async (c) => {
    parseQuery(c, lifeEmptyQuerySchema);
    const input = parseBodyRequest(c, adapter.updateSchema);
    return idempotentResponse(
      c,
      await correctRecord(
        requestContext(c),
        mutating(c),
        adapter.domain,
        c.req.param('id'),
        input,
        ifMatchVersion(c),
      ),
    );
  });

  lifeRoutes.delete(`/${adapter.path}/:id`, async (c) => {
    parseQuery(c, lifeEmptyQuerySchema);
    return idempotentResponse(
      c,
      await archiveRecord(
        requestContext(c),
        mutating(c),
        adapter.domain,
        c.req.param('id'),
        ifMatchVersion(c),
      ),
    );
  });
}
