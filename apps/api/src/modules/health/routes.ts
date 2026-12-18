import { healthResponseSchema } from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get('/health', async (c) => {
  let dbOk: boolean;

  try {
    const row = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    dbOk = row?.ok === 1;
  } catch {
    dbOk = false;
  }

  const dbStatus = dbOk ? 'ok' : 'unavailable';
  const status = dbOk ? 'ok' : 'degraded';

  const payload = healthResponseSchema.parse({
    status,
    db: dbStatus,
    version: c.env.APP_VERSION || 'dev',
    time: new Date().toISOString(),
    ready: dbOk,
    checks: {
      process: 'ok',
      app: 'ok',
      db: dbStatus,
    },
  });

  return c.json(payload, dbOk ? 200 : 503);
});
