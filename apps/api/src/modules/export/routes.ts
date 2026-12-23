import {
  forbidden,
  hasRecentAuth,
  notFound,
  unauthenticated,
  validationError,
} from '@personal-os/domain';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../env';
import { authRequired } from '../../middleware/csrf';
import { jsonOk } from '../auth/http';
import { EXPORT_TABLES, isExportTable } from './tables';

const PAGE_LIMIT_DEFAULT = 500;
const PAGE_LIMIT_MAX = 1000;

const pageQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT),
});

export const exportRoutes = new Hono<AppEnv>();
exportRoutes.use('*', authRequired);
// Exportar leva todos os dados pessoais de uma vez: exige reautenticação recente (passkey), para que
// uma sessão roubada ou esquecida aberta não baste para levar o histórico inteiro.
exportRoutes.use('*', async (c, next) => {
  const session = c.get('session');
  if (session === null) throw unauthenticated();
  if (!hasRecentAuth(session.lastReauthenticatedAt, Date.now())) {
    throw forbidden('Reautenticação recente necessária.');
  }
  await next();
});

const MANIFEST_BATCH_SIZE = 25;

/** Contagens por tabela; um único `batch` mantém o custo em uma ida ao D1. */
exportRoutes.get('/manifest', async (c) => {
  const client = c.get('db').$client;
  // Lotes de no máximo 25 consultas: o plano gratuito do D1 limita as consultas por invocação.
  const results: Awaited<ReturnType<typeof client.batch>> = [];
  for (let start = 0; start < EXPORT_TABLES.length; start += MANIFEST_BATCH_SIZE) {
    const slice = EXPORT_TABLES.slice(start, start + MANIFEST_BATCH_SIZE);
    results.push(
      ...(await client.batch(
        slice.map((table) => client.prepare(`SELECT count(*) AS n FROM "${table}"`)),
      )),
    );
  }
  const tables = EXPORT_TABLES.map((name, index) => ({
    name,
    count: Number((results[index]?.results?.[0] as { n?: number } | undefined)?.n ?? 0),
  }));
  return jsonOk(c, { format: 'aegis-export', version: 1, tables });
});

/**
 * Páginas por `rowid` (estável e indexado). O nome da tabela só é interpolado
 * depois de validado contra a lista fixa.
 */
exportRoutes.get('/tables/:name', async (c) => {
  const name = c.req.param('name');
  if (!isExportTable(name)) throw notFound('Tabela não exportável.');
  const parsed = pageQuerySchema.safeParse(c.req.query());
  if (!parsed.success) throw validationError('Parâmetros de consulta inválidos.');
  const { after, limit } = parsed.data;

  const client = c.get('db').$client;
  const { results } = await client
    .prepare(`SELECT rowid AS "__rowid", * FROM "${name}" WHERE rowid > ? ORDER BY rowid LIMIT ?`)
    .bind(after, limit + 1)
    .all<Record<string, unknown> & { __rowid: number }>();

  const hasMore = results.length > limit;
  const page = hasMore ? results.slice(0, limit) : results;
  const last = page[page.length - 1];
  return jsonOk(c, {
    table: name,
    rows: page,
    nextAfter: hasMore && last !== undefined ? last.__rowid : null,
  });
});
